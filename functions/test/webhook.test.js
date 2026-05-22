'use strict';

const { expect } = require('chai');
const admin = require('firebase-admin');

const PROJECT_ID = 'demo-raioxcapilar';
const WEBHOOK_URL = `http://localhost:5001/${PROJECT_ID}/southamerica-east1/hotmartWebhook`;
const VALID_HOTTOK = 'test-hottok';

let db;
let auth;

before(() => {
  if (!admin.apps.length) {
    admin.initializeApp({ projectId: PROJECT_ID });
  }
  db = admin.firestore();
  auth = admin.auth();
});

function makeEvent(eventType, productId, email, nextChargeDate) {
  return {
    id: `evt-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    event: eventType,
    data: {
      buyer: { email, name: 'Test User' },
      product: { id: productId },
      purchase: {
        status: 'APPROVED',
        next_charge_date: nextChargeDate || null,
      },
    },
  };
}

async function postWebhook(payload, hottok = VALID_HOTTOK) {
  const res = await fetch(WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hotmart-hottok': hottok,
    },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: await res.text() };
}

describe('hotmartWebhook', () => {
  describe('signature verification', () => {
    it('rejects invalid hottok with 401', async () => {
      const payload = makeEvent('PURCHASE_APPROVED', '7783688', `sig-${Date.now()}@example.com`);
      const res = await postWebhook(payload, 'wrong-hottok');
      expect(res.status).to.equal(401);
    });

    it('accepts valid hottok', async () => {
      const payload = makeEvent('PURCHASE_APPROVED', '7783688', `valid-${Date.now()}@example.com`);
      const res = await postWebhook(payload);
      expect(res.status).to.equal(200);
    });
  });

  describe('idempotency', () => {
    it('returns 200 on duplicate event without re-processing', async () => {
      const email = `idem-${Date.now()}@example.com`;
      const payload = makeEvent('PURCHASE_APPROVED', '7783688', email);

      const first = await postWebhook(payload);
      expect(first.status).to.equal(200);

      const second = await postWebhook(payload);
      expect(second.status).to.equal(200);
      expect(second.body).to.include('Already processed');

      const snap = await db
        .collection('webhook_events')
        .where('hotmartEventId', '==', payload.id)
        .get();
      expect(snap.size).to.equal(1);
    });
  });

  describe('PURCHASE_APPROVED B2C (productId=7783688)', () => {
    it('grants 3 credits to user', async () => {
      const email = `b2c-${Date.now()}@example.com`;
      const payload = makeEvent('PURCHASE_APPROVED', '7783688', email);

      const res = await postWebhook(payload);
      expect(res.status).to.equal(200);

      const userRecord = await auth.getUserByEmail(email);
      const userDoc = await db.collection('users').doc(userRecord.uid).get();
      const data = userDoc.data();

      expect(data.plan).to.equal('b2c');
      expect(data.credits).to.equal(3);
    });
  });

  describe('PURCHASE_APPROVED Loja subscription (productId=7783788)', () => {
    it('sets plan=loja and planActiveUntil', async () => {
      const email = `loja-${Date.now()}@example.com`;
      const nextChargeDate = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString();
      const payload = makeEvent('PURCHASE_APPROVED', '7783788', email, nextChargeDate);

      const res = await postWebhook(payload);
      expect(res.status).to.equal(200);

      const userRecord = await auth.getUserByEmail(email);
      const userDoc = await db.collection('users').doc(userRecord.uid).get();
      const data = userDoc.data();

      expect(data.plan).to.equal('loja');
      expect(data.planActiveUntil).to.not.be.null;
      expect(data.gracePeriodUntil).to.be.null;
      expect(data.subscriptionCanceled).to.equal(false);
    });
  });

  describe('PURCHASE_REFUNDED B2C', () => {
    it('zeros credits on refund', async () => {
      const email = `refund-${Date.now()}@example.com`;

      await postWebhook(makeEvent('PURCHASE_APPROVED', '7783688', email));

      const refundPayload = makeEvent('PURCHASE_REFUNDED', '7783688', email);
      const res = await postWebhook(refundPayload);
      expect(res.status).to.equal(200);

      const userRecord = await auth.getUserByEmail(email);
      const userDoc = await db.collection('users').doc(userRecord.uid).get();
      expect(userDoc.data().credits).to.equal(0);
    });
  });

  describe('PURCHASE_DELAYED', () => {
    it('sets gracePeriodUntil to ~5 days from now', async () => {
      const email = `delayed-${Date.now()}@example.com`;
      const nextChargeDate = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString();

      await postWebhook(makeEvent('PURCHASE_APPROVED', '7783757', email, nextChargeDate));

      const res = await postWebhook(makeEvent('PURCHASE_DELAYED', '7783757', email));
      expect(res.status).to.equal(200);

      const userRecord = await auth.getUserByEmail(email);
      const userDoc = await db.collection('users').doc(userRecord.uid).get();
      const data = userDoc.data();

      expect(data.gracePeriodUntil).to.not.be.null;
      const graceDate = data.gracePeriodUntil.toDate();
      const diffDays = (graceDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
      expect(diffDays).to.be.closeTo(5, 0.1);
    });
  });

  describe('unknown product', () => {
    it('returns 400 for unrecognized product id', async () => {
      const payload = makeEvent('PURCHASE_APPROVED', '9999999', 'buyer@example.com');
      const res = await postWebhook(payload);
      expect(res.status).to.equal(400);
    });
  });
});
