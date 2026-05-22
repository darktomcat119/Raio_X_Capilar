/**
 * Run against the local emulator:
 *   EMULATOR=true npm run simulate:webhook
 *
 * Run against production (requires HOTTOK env var):
 *   HOTTOK=<your_hottok> npm run simulate:webhook
 */

import * as https from 'https';
import * as http from 'http';

const USE_EMULATOR = process.env.EMULATOR === 'true';
const HOTTOK = process.env.HOTTOK ?? 'test-hottok';
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? 'raio-x-capilar';

const BASE_URL = USE_EMULATOR
  ? `http://localhost:5001/${PROJECT_ID}/southamerica-east1/hotmartWebhook`
  : `https://southamerica-east1-${PROJECT_ID}.cloudfunctions.net/hotmartWebhook`;

const TEST_EMAIL = 'test-buyer@example.com';

const payloads = {
  PURCHASE_APPROVED_B2C: {
    id: `evt-b2c-approved-${Date.now()}`,
    event: 'PURCHASE_APPROVED',
    data: {
      buyer: { email: TEST_EMAIL, name: 'Test Buyer' },
      product: { id: '7783688', name: 'Diagnóstico Capilar' },
      purchase: { status: 'APPROVED', next_charge_date: null },
    },
  },
  PURCHASE_APPROVED_SALAO: {
    id: `evt-salao-approved-${Date.now()}`,
    event: 'PURCHASE_APPROVED',
    data: {
      buyer: { email: TEST_EMAIL, name: 'Test Buyer' },
      product: { id: '7783757', name: 'Plano Salão' },
      purchase: {
        status: 'APPROVED',
        next_charge_date: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString(),
      },
    },
  },
  PURCHASE_APPROVED_LOJA: {
    id: `evt-loja-approved-${Date.now()}`,
    event: 'PURCHASE_APPROVED',
    data: {
      buyer: { email: TEST_EMAIL, name: 'Test Buyer' },
      product: { id: '7783788', name: 'Plano Loja' },
      purchase: {
        status: 'APPROVED',
        next_charge_date: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString(),
      },
    },
  },
  PURCHASE_REFUNDED: {
    id: `evt-refund-${Date.now()}`,
    event: 'PURCHASE_REFUNDED',
    data: {
      buyer: { email: TEST_EMAIL, name: 'Test Buyer' },
      product: { id: '7783688', name: 'Diagnóstico Capilar' },
      purchase: { status: 'REFUNDED' },
    },
  },
  SUBSCRIPTION_CANCELLATION: {
    id: `evt-cancel-${Date.now()}`,
    event: 'SUBSCRIPTION_CANCELLATION',
    data: {
      buyer: { email: TEST_EMAIL, name: 'Test Buyer' },
      product: { id: '7783757', name: 'Plano Salão' },
      purchase: { status: 'CANCELED' },
    },
  },
  PURCHASE_DELAYED: {
    id: `evt-delayed-${Date.now()}`,
    event: 'PURCHASE_DELAYED',
    data: {
      buyer: { email: TEST_EMAIL, name: 'Test Buyer' },
      product: { id: '7783757', name: 'Plano Salão' },
      purchase: { status: 'DELAYED' },
    },
  },
};

function post(url: string, body: object): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(bodyStr),
        'x-hotmart-hottok': HOTTOK,
      },
    };

    const req = (urlObj.protocol === 'https:' ? https : http).request(options, (res) => {
      let data = '';
      res.on('data', (chunk: Buffer) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
    });

    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

async function run(): Promise<void> {
  const eventName = process.argv[2];

  if (eventName && eventName in payloads) {
    const payload = payloads[eventName as keyof typeof payloads];
    console.log(`\nSending ${eventName} to ${BASE_URL}`);
    const result = await post(BASE_URL, payload);
    console.log(`Status: ${result.status}`);
    console.log(`Response: ${result.body}`);
    return;
  }

  console.log(`\nAvailable events: ${Object.keys(payloads).join(', ')}`);
  console.log(`Usage: npm run simulate:webhook <EVENT_NAME>`);
  console.log('\nSending all events sequentially...\n');

  for (const [name, payload] of Object.entries(payloads)) {
    console.log(`--- ${name} ---`);
    try {
      const result = await post(BASE_URL, payload);
      console.log(`Status: ${result.status} | ${result.body}`);
    } catch (err) {
      console.error(`Error: ${err}`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

run().catch(console.error);
