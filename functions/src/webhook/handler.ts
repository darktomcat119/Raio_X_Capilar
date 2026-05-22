import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';
import { db, COLLECTIONS } from '../lib/firestore';
import { logAudit } from '../lib/audit';
import { verifyHottok } from './verifySignature';
import {
  handlePurchaseApproved,
  handleRefund,
  handleSubscriptionCancel,
  handleOverdue,
} from './handlers';
import { HotmartEvent } from './types';

const REGION = 'southamerica-east1';

export const hotmartWebhook = functions
  .region(REGION)
  .https.onRequest(async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    const hottok = req.headers['x-hotmart-hottok'] as string | undefined;
    if (!verifyHottok(hottok)) {
      await logAudit('webhook_invalid', '', { reason: 'invalid_hottok', ip: req.ip });
      functions.logger.warn('webhook_invalid: bad hottok');
      res.status(401).send('Unauthorized');
      return;
    }

    const event = req.body as HotmartEvent;
    if (!event?.id) {
      await logAudit('webhook_invalid', '', { reason: 'missing_event_id' });
      res.status(400).send('Bad Request: missing event id');
      return;
    }

    const eventRef = db.collection(COLLECTIONS.webhookEvents).doc(event.id);

    try {
      const existing = await eventRef.get();
      if (existing.exists) {
        functions.logger.info('webhook idempotent skip', { eventId: event.id });
        res.status(200).send('Already processed');
        return;
      }

      const productIdStr = String(event.data?.product?.id ?? '');
      const plansSnap = await db
        .collection(COLLECTIONS.plans)
        .where('productId', '==', productIdStr)
        .limit(1)
        .get();

      if (plansSnap.empty) {
        await logAudit('webhook_invalid', '', { reason: 'unknown_product', productId: productIdStr, eventId: event.id });
        await eventRef.set({
          hotmartEventId: event.id,
          eventType: event.event,
          processedAt: admin.firestore.FieldValue.serverTimestamp(),
          payload: event,
          result: 'error',
          errorMessage: 'unknown_product',
        });
        res.status(400).send('Unknown product');
        return;
      }

      const plan = plansSnap.docs[0].data() as import('../lib/firestore').PlanDoc;
      const email = event.data.buyer.email.toLowerCase();

      let uid: string;
      try {
        const userRecord = await admin.auth().getUserByEmail(email);
        uid = userRecord.uid;
      } catch {
        const newUser = await admin.auth().createUser({ email });
        uid = newUser.uid;
        functions.logger.info('created new user for webhook', { email, uid });
      }

      switch (event.event) {
        case 'PURCHASE_APPROVED':
          await handlePurchaseApproved(uid, plan, event);
          break;
        case 'PURCHASE_CANCELED':
        case 'PURCHASE_REFUNDED':
          await handleRefund(uid, plan);
          break;
        case 'SUBSCRIPTION_CANCELLATION':
          await handleSubscriptionCancel(uid);
          break;
        case 'PURCHASE_DELAYED':
          await handleOverdue(uid);
          break;
        default:
          functions.logger.info('unhandled webhook event type', { eventType: event.event });
      }

      await eventRef.set({
        hotmartEventId: event.id,
        eventType: event.event,
        processedAt: admin.firestore.FieldValue.serverTimestamp(),
        payload: event,
        result: 'success',
      });

      res.status(200).send('OK');
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      functions.logger.error('webhook processing error', { eventId: event.id, error: errorMessage });

      await eventRef.set({
        hotmartEventId: event.id,
        eventType: event.event ?? 'unknown',
        processedAt: admin.firestore.FieldValue.serverTimestamp(),
        payload: event,
        result: 'error',
        errorMessage,
      }).catch(() => undefined);

      await logAudit('webhook_invalid', '', { reason: 'processing_error', error: errorMessage, eventId: event.id })
        .catch(() => undefined);

      res.status(500).send('Internal Server Error');
    }
  });
