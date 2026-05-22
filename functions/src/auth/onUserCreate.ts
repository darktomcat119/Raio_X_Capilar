import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';
import { db, COLLECTIONS } from '../lib/firestore';

const REGION = 'southamerica-east1';

export const onUserCreate = functions
  .region(REGION)
  .auth.user()
  .onCreate(async (user) => {
    await db.collection(COLLECTIONS.users).doc(user.uid).set({
      email: user.email ?? '',
      plan: null,
      credits: 0,
      planActiveUntil: null,
      gracePeriodUntil: null,
      subscriptionCanceled: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      lastLogin: admin.firestore.FieldValue.serverTimestamp(),
    });

    functions.logger.info('user profile created', { uid: user.uid, email: user.email });
  });
