import * as admin from 'firebase-admin';

admin.initializeApp();

const ADMIN_EMAIL = 'rafa.lima.rodriguess@gmail.com';

async function setAdmin(): Promise<void> {
  const db = admin.firestore();
  const auth = admin.auth();

  let uid: string;
  try {
    const user = await auth.getUserByEmail(ADMIN_EMAIL);
    uid = user.uid;
    console.log(`found existing user: ${uid}`);
  } catch {
    const newUser = await auth.createUser({ email: ADMIN_EMAIL });
    uid = newUser.uid;
    console.log(`created new user: ${uid}`);
  }

  await db.collection('users').doc(uid).set(
    {
      email: ADMIN_EMAIL,
      plan: 'admin',
      credits: 0,
      planActiveUntil: null,
      gracePeriodUntil: null,
      subscriptionCanceled: false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log(`admin plan set for ${ADMIN_EMAIL} (uid: ${uid})`);
  process.exit(0);
}

setAdmin().catch((err) => {
  console.error(err);
  process.exit(1);
});
