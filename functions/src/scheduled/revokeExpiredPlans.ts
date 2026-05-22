import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';
import { db, COLLECTIONS } from '../lib/firestore';
import { logAudit } from '../lib/audit';

const REGION = 'southamerica-east1';

export const revokeExpiredPlans = functions
  .region(REGION)
  .pubsub.schedule('every 24 hours')
  .onRun(async () => {
    const now = admin.firestore.Timestamp.now();

    const snap = await db
      .collection(COLLECTIONS.users)
      .where('plan', 'in', ['loja', 'salao'])
      .where('planActiveUntil', '<', now)
      .get();

    if (snap.empty) {
      functions.logger.info('revokeExpiredPlans: no expired plans found');
      return;
    }

    const batch = db.batch();
    const auditPromises: Promise<void>[] = [];

    for (const doc of snap.docs) {
      const data = doc.data();
      const gracePeriodUntil: admin.firestore.Timestamp | null = data.gracePeriodUntil ?? null;

      if (gracePeriodUntil && gracePeriodUntil.toMillis() >= now.toMillis()) {
        functions.logger.info('revokeExpiredPlans: user in grace period', { uid: doc.id });
        continue;
      }

      batch.update(doc.ref, {
        plan: null,
        planActiveUntil: null,
        gracePeriodUntil: null,
        subscriptionCanceled: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      auditPromises.push(
        logAudit('plan_expired', doc.id, {
          previousPlan: data.plan,
          planActiveUntil: data.planActiveUntil?.toDate().toISOString(),
        })
      );
    }

    await batch.commit();
    await Promise.all(auditPromises);
    functions.logger.info('revokeExpiredPlans: completed', { processed: snap.size });
  });
