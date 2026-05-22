'use strict';

const { expect } = require('chai');
const admin = require('firebase-admin');

const PROJECT_ID = 'demo-raioxcapilar';
const CALLABLE_URL = `http://localhost:5001/${PROJECT_ID}/southamerica-east1/submitDiagnostic`;

let db;
let auth;

before(() => {
  if (!admin.apps.length) {
    admin.initializeApp({ projectId: PROJECT_ID });
  }
  db = admin.firestore();
  auth = admin.auth();
});

async function callSubmitDiagnostic(idToken, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (idToken) headers['Authorization'] = `Bearer ${idToken}`;

  const res = await fetch(CALLABLE_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });
  return { status: res.status, body: await res.json() };
}

async function createTestUser(email, planData) {
  let uid;
  try {
    const existing = await auth.getUserByEmail(email);
    uid = existing.uid;
  } catch {
    const user = await auth.createUser({ email, password: 'test123456' });
    uid = user.uid;
  }

  await db.collection('users').doc(uid).set({
    email,
    credits: 0,
    planActiveUntil: null,
    gracePeriodUntil: null,
    subscriptionCanceled: false,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastLogin: admin.firestore.FieldValue.serverTimestamp(),
    ...planData,
  });

  const customToken = await auth.createCustomToken(uid);
  const tokenRes = await fetch(
    'http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    }
  );
  const tokenData = await tokenRes.json();
  return { uid, idToken: tokenData.idToken };
}

const validAnswers = {
  tipo: 'liso',
  comportamento: 'oleoso',
  queixa: ['oleosidade'],
  freq: 'diario',
  rotina: 'eventual',
};

describe('submitDiagnostic callable', () => {
  describe('authentication', () => {
    it('throws UNAUTHENTICATED when no auth token', async () => {
      const res = await callSubmitDiagnostic(null, { answers: validAnswers });
      expect(res.body.error.status).to.equal('UNAUTHENTICATED');
    });
  });

  describe('B2C with credits=0', () => {
    it('throws FAILED_PRECONDITION', async () => {
      const email = `nocredits-${Date.now()}@test.com`;
      const { idToken } = await createTestUser(email, { plan: 'b2c', credits: 0 });
      const res = await callSubmitDiagnostic(idToken, { answers: validAnswers });
      expect(res.body.error.status).to.equal('FAILED_PRECONDITION');
    });
  });

  describe('B2C with credits=3', () => {
    it('decrements credits to 2 and creates diagnostic', async () => {
      const email = `hascredits-${Date.now()}@test.com`;
      const { uid, idToken } = await createTestUser(email, { plan: 'b2c', credits: 3 });

      const res = await callSubmitDiagnostic(idToken, { answers: validAnswers });
      expect(res.body.result.success).to.equal(true);
      expect(res.body.result.profileKey).to.be.a('string');

      const userDoc = await db.collection('users').doc(uid).get();
      expect(userDoc.data().credits).to.equal(2);

      const diagSnap = await db.collection('diagnostics').where('uid', '==', uid).get();
      expect(diagSnap.size).to.equal(1);
    });

    it('ignores clientName for B2C users', async () => {
      const email = `b2c-cn-${Date.now()}@test.com`;
      const { uid, idToken } = await createTestUser(email, { plan: 'b2c', credits: 3 });

      await callSubmitDiagnostic(idToken, { answers: validAnswers, clientName: 'Maria' });

      const snap = await db.collection('diagnostics').where('uid', '==', uid).get();
      expect(snap.docs[0].data().clientName).to.be.undefined;
    });
  });

  describe('expired subscription', () => {
    it('throws PERMISSION_DENIED when both planActiveUntil and gracePeriodUntil are past', async () => {
      const past = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
      const email = `expired-${Date.now()}@test.com`;
      const { idToken } = await createTestUser(email, {
        plan: 'loja',
        planActiveUntil: past,
        gracePeriodUntil: past,
      });
      const res = await callSubmitDiagnostic(idToken, { answers: validAnswers });
      expect(res.body.error.status).to.equal('PERMISSION_DENIED');
    });

    it('succeeds when subscription expired but grace period is still active', async () => {
      const past = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000));
      const future = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));
      const email = `grace-${Date.now()}@test.com`;
      const { idToken } = await createTestUser(email, {
        plan: 'salao',
        planActiveUntil: past,
        gracePeriodUntil: future,
      });
      const res = await callSubmitDiagnostic(idToken, { answers: validAnswers });
      expect(res.body.result.success).to.equal(true);
    });
  });

  describe('profile calculation — all 6 outcomes', () => {
    async function getProfile(answers) {
      const email = `prof-${Date.now()}-${Math.random().toString(36).slice(2)}@test.com`;
      const { idToken } = await createTestUser(email, { plan: 'b2c', credits: 5 });
      const res = await callSubmitDiagnostic(idToken, { answers });
      return res.body.result.profileKey;
    }

    it('returns crespo for tipo=crespo', async () => {
      const k = await getProfile({ tipo: 'crespo', comportamento: 'seco', queixa: [], freq: 'semanal', rotina: 'nenhum' });
      expect(k).to.equal('crespo');
    });
    it('returns cacheado for tipo=cacheado', async () => {
      const k = await getProfile({ tipo: 'cacheado', comportamento: 'seco', queixa: [], freq: 'semanal', rotina: 'nenhum' });
      expect(k).to.equal('cacheado');
    });
    it('returns ondulado for tipo=ondulado', async () => {
      const k = await getProfile({ tipo: 'ondulado', comportamento: 'normal', queixa: [], freq: 'duas', rotina: 'basica' });
      expect(k).to.equal('ondulado');
    });
    it('returns liso_oleoso for liso+oleoso', async () => {
      const k = await getProfile({ tipo: 'liso', comportamento: 'oleoso', queixa: [], freq: 'diario', rotina: 'nenhum' });
      expect(k).to.equal('liso_oleoso');
    });
    it('returns liso_seco for liso+seco', async () => {
      const k = await getProfile({ tipo: 'liso', comportamento: 'seco', queixa: ['ressecamento'], freq: 'duas', rotina: 'eventual' });
      expect(k).to.equal('liso_seco');
    });
    it('returns ondulado for liso+frizz', async () => {
      const k = await getProfile({ tipo: 'liso', comportamento: 'frizz', queixa: ['frizz'], freq: 'duas', rotina: 'basica' });
      expect(k).to.equal('ondulado');
    });
    it('returns liso_oleoso as default for liso+normal', async () => {
      const k = await getProfile({ tipo: 'liso', comportamento: 'normal', queixa: [], freq: 'duas', rotina: 'basica' });
      expect(k).to.equal('liso_oleoso');
    });
  });

  describe('no plan', () => {
    it('throws PERMISSION_DENIED for user with plan=null', async () => {
      const email = `noplan-${Date.now()}@test.com`;
      const { idToken } = await createTestUser(email, { plan: null });
      const res = await callSubmitDiagnostic(idToken, { answers: validAnswers });
      expect(res.body.error.status).to.equal('PERMISSION_DENIED');
    });
  });
});
