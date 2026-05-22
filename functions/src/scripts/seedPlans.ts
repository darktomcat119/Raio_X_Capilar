import * as admin from 'firebase-admin';

admin.initializeApp();
const db = admin.firestore();

const plans = [
  {
    planKey: 'b2c',
    productId: '7783688',
    name: 'Diagnóstico Capilar (Consumidora)',
    type: 'one_time',
    creditsGranted: 3,
  },
  {
    planKey: 'salao',
    productId: '7783757',
    name: 'Plano Salão',
    type: 'subscription',
    creditsGranted: null,
  },
  {
    planKey: 'loja',
    productId: '7783788',
    name: 'Plano Loja',
    type: 'subscription',
    creditsGranted: null,
  },
];

async function seed(): Promise<void> {
  for (const plan of plans) {
    await db.collection('plans').doc(plan.planKey).set(plan);
    console.log(`seeded plan: ${plan.planKey}`);
  }
  console.log('seed complete');
  process.exit(0);
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
