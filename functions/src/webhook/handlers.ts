import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import { db, COLLECTIONS, PlanDoc } from '../lib/firestore';
import { logAudit } from '../lib/audit';
import { HotmartEvent } from './types';

const GRACE_DAYS = 5;
const DEFAULT_SUBSCRIPTION_DAYS = 31;

function daysFromNow(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

export async function handlePurchaseApproved(
  uid: string,
  plan: PlanDoc,
  event: HotmartEvent
): Promise<void> {
  const userRef = db.collection(COLLECTIONS.users).doc(uid);
  const email = event.data.buyer.email.toLowerCase();

  if (plan.type === 'one_time') {
    const credits = plan.creditsGranted ?? 3;
    await db.runTransaction(async (tx) => {
      const userDoc = await tx.get(userRef);
      const existing = userDoc.exists ? (userDoc.data()?.credits ?? 0) : 0;
      tx.set(
        userRef,
        {
          email,
          plan: plan.planKey,
          credits: existing + credits,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });
  } else {
    const rawDate = event.data.purchase?.next_charge_date;
    const nextCharge = rawDate ? new Date(rawDate) : daysFromNow(DEFAULT_SUBSCRIPTION_DAYS);

    await userRef.set(
      {
        email,
        plan: plan.planKey,
        planActiveUntil: admin.firestore.Timestamp.fromDate(nextCharge),
        gracePeriodUntil: null,
        subscriptionCanceled: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  await logAudit('plan_activated', uid, {
    planKey: plan.planKey,
    hotmartEventId: event.id,
    email,
  });
  functions.logger.info('plan_activated', { uid, planKey: plan.planKey });
}

export async function handleRefund(uid: string, plan: PlanDoc): Promise<void> {
  const userRef = db.collection(COLLECTIONS.users).doc(uid);

  if (plan.type === 'one_time') {
    await userRef.set(
      {
        credits: 0,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  } else {
    await userRef.set(
      {
        plan: null,
        planActiveUntil: null,
        gracePeriodUntil: null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  await logAudit('refund_processed', uid, { planKey: plan.planKey });
  functions.logger.info('refund_processed', { uid, planKey: plan.planKey });
}

export async function handleSubscriptionCancel(uid: string): Promise<void> {
  const userRef = db.collection(COLLECTIONS.users).doc(uid);
  await userRef.set(
    {
      subscriptionCanceled: true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await logAudit('plan_canceled', uid, {});
  functions.logger.info('plan_canceled', { uid });
}

export async function handleOverdue(uid: string): Promise<void> {
  const userRef = db.collection(COLLECTIONS.users).doc(uid);
  const gracePeriodUntil = admin.firestore.Timestamp.fromDate(daysFromNow(GRACE_DAYS));

  await userRef.set(
    {
      gracePeriodUntil,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await logAudit('overdue_grace_started', uid, { gracePeriodUntil: gracePeriodUntil.toDate().toISOString() });
  functions.logger.info('overdue_grace_started', { uid });
}
