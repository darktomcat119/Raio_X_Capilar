# Raio X Capilar — Backend

## 1. Project overview

Raio X Capilar is a hair-diagnostic SaaS. Users answer 5 questions about their hair, and the system produces a personalised protocol with product recommendations and a weekly schedule. The frontend is a single static HTML file (`diagnosticocapilar.updated.html`) hosted on Netlify at raioxcapilar.com.br.

This repository contains the Firebase backend: Cloud Functions (Node.js 20 / TypeScript), Firestore Security Rules, Hotmart webhook integration, and operational scripts. The system supports three paid plans (B2C one-time credits, Salão monthly subscription, Loja monthly subscription) plus an admin role. Plan activation, cancellation, and grace-period management are all driven by Hotmart webhook events with no manual intervention required.

## 2. Stack and architecture

```
raioxcapilar.com.br (Netlify)
        │ Firebase compat SDK (CDN)
        ▼
Firebase Authentication ──► onUserCreate trigger
        │                         │
        │                         ▼
        │                  Firestore: users/{uid}
        │
        ├── submitDiagnostic (Callable Function)
        │       reads users/{uid}, writes diagnostics/{id}, audit_logs
        │
        ├── revokeExpiredPlans (Scheduled, every 24h)
        │       reads users, revokes expired subscriptions
        │
Hotmart ──► hotmartWebhook (HTTP POST)
                verifies Hottok → looks up plans → creates/updates users
                writes webhook_events (idempotency) + audit_logs
```

Collections: `users`, `plans`, `diagnostics`, `webhook_events`, `audit_logs`

## 3. Setup for first-time developer

**Prerequisites:** Node.js 20, Firebase CLI (`npm install -g firebase-tools`)

```bash
# 1. Clone the repo and install dependencies
cd functions
npm install

# 2. Log in to Firebase
firebase login

# 3. Set the project (replace with your actual project ID)
firebase use <YOUR_PROJECT_ID>

# 4. Set the Hotmart Hottok secret (for local dev)
firebase functions:config:set hotmart.hottok="YOUR_HOTTOK_VALUE"

# 5. Build TypeScript
npm run build
```

## 4. Local development workflow

```bash
# Start all emulators (Auth, Firestore, Functions, UI on :4000)
firebase emulators:start

# In another terminal — build and watch
cd functions && npm run build:watch

# Seed the plans collection into the emulator
FIRESTORE_EMULATOR_HOST=localhost:8080 npm run seed:plans

# Simulate a Hotmart webhook event against the emulator
EMULATOR=true npm run simulate:webhook PURCHASE_APPROVED_B2C

# Run the full test suite (emulators must be running)
npm test

# View function logs
firebase functions:log
```

Set `USE_EMULATOR = true` in `diagnosticocapilar.updated.html` to point the frontend at the local emulators while developing.

## 5. Deployment

```bash
# Deploy everything
firebase deploy

# Deploy only Cloud Functions
firebase deploy --only functions

# Deploy only Firestore Security Rules
firebase deploy --only firestore:rules

# Deploy only Firestore indexes
firebase deploy --only firestore:indexes

# Run seed and admin scripts against production (requires ADC or service account)
npm run seed:plans
npm run set:admin
```

After first deploy, register the webhook URL in Hotmart:
```
https://southamerica-east1-<YOUR_PROJECT_ID>.cloudfunctions.net/hotmartWebhook
```

## 6. How to swap Hotmart product IDs

Product IDs live in Firestore, not in code. No redeploy needed.

1. Open Firebase Console → Firestore → `plans` collection
2. Click the document for the plan you want to update (`b2c`, `salao`, or `loja`)
3. Edit the `productId` field with the new Hotmart product ID (string)
4. Save — the change takes effect immediately on the next webhook event

## 7. How to rotate the Hottok

**Option A — Functions config (gen 1):**
```bash
firebase functions:config:set hotmart.hottok="NEW_VALUE"
firebase deploy --only functions
```

**Option B — Secret Manager (recommended for production):**
1. Open Google Cloud Console → Secret Manager → create/update secret `hotmart_hottok`
2. Grant the Cloud Functions service account `roles/secretmanager.secretAccessor`
3. Update `handler.ts` to use `defineSecret('hotmart_hottok')` from `firebase-functions/v2` (requires migrating to gen 2 functions)

## 8. How to add a new admin

**Option A — script:**
```bash
# Edit ADMIN_EMAIL in src/scripts/setAdmin.ts if needed, then:
npm run build && npm run set:admin
```

**Option B — manual Firestore:**
1. Firebase Console → Firestore → `users` collection
2. Find the document for the user (search by email in Auth Console to get their UID)
3. Set the `plan` field to `"admin"`
4. The user will have admin access on their next Firestore read (no logout required)

## 9. How to read audit_logs

**Firebase Console path:** Firestore → `audit_logs` collection

**Useful filters (Console or script):**
```
action == "webhook_invalid"    → failed or suspicious webhook calls
action == "plan_activated"     → successful purchases
action == "refund_processed"   → refunds/chargebacks
action == "plan_expired"       → subscriptions automatically revoked
action == "credit_consumed"    → B2C diagnostics performed
```

**Action meanings:**

| action | meaning |
|---|---|
| `plan_activated` | Hotmart PURCHASE_APPROVED processed |
| `plan_canceled` | Subscription cancellation received (access until planActiveUntil) |
| `plan_expired` | Scheduled function revoked access after planActiveUntil |
| `credit_consumed` | B2C user completed a diagnostic |
| `refund_processed` | Refund webhook received — access revoked immediately |
| `webhook_invalid` | Bad Hottok or unknown product ID |
| `overdue_grace_started` | PURCHASE_DELAYED received — 5-day grace period started |
| `admin_set` | Admin plan granted via script |
| `diagnostic_created` | Subscription user completed a diagnostic |

## 10. How to verify webhook health

**Cloud Logging filter:**
```
resource.type="cloud_function"
resource.labels.function_name="hotmartWebhook"
```

**Common error patterns:**

| Log message | Cause | Fix |
|---|---|---|
| `webhook_invalid: bad hottok` | Hottok mismatch | Verify Hotmart webhook config matches `functions:config` |
| `unknown_product` in audit_logs | Product ID not in `plans` collection | Add/update the plan document in Firestore (section 6) |
| `processing_error` in webhook_events | Unhandled exception | Check full stack trace in Cloud Logging |
| Function timeout | Slow Firestore or Auth operation | Check Firestore index coverage; inspect Cloud Trace |

**Check idempotency:** If the same `hotmartEventId` appears twice in `webhook_events`, the second has `result: success` but body `"Already processed"` — this is correct behaviour.

## 11. Hotmart sandbox setup

1. Log in to Hotmart → Products → select your product
2. Go to **Webhooks** (Ferramentas → Integrações → Webhooks)
3. Add the webhook URL: `https://southamerica-east1-<PROJECT_ID>.cloudfunctions.net/hotmartWebhook`
4. Copy the **Hottok** shown and run:
   ```bash
   firebase functions:config:set hotmart.hottok="COPIED_VALUE"
   firebase deploy --only functions
   ```
5. In Hotmart sandbox, create a test purchase for each product ID
6. Verify in Firestore that the user document was updated and in `webhook_events` that the event was recorded
7. Use the emulator + `simulateWebhook.ts` to iterate faster without real Hotmart calls

## 12. Cost expectations and budget alerts

Estimated costs at 100 active users/month on the Spark (free) plan:
- **Cloud Functions invocations:** ~3,000–5,000/month (well within 2M free tier)
- **Firestore reads/writes:** ~50,000/month (well within 50K free daily reads)
- **Auth:** free up to 10,000 MAU

At scale (10,000 users), you will exceed the Spark plan. Switch to Blaze (pay-as-you-go) and set budget alerts:

1. Google Cloud Console → Billing → Budgets & alerts
2. Create a budget for the Firebase project
3. Set alerts at 50%, 90%, and 100% of your monthly budget threshold

Scheduled function `revokeExpiredPlans` runs once per day — negligible cost.

## 13. Troubleshooting

**"Permission denied" on Firestore from client:**
- The Security Rules only allow users to read their own `users/{uid}` document.
- All writes to `diagnostics` and `users` go through Cloud Functions — the client cannot write directly.
- Check that the user is authenticated before reading.

**"Functions not found" after deploy:**
- Confirm the region in `firebase.json` and in the function definitions both say `southamerica-east1`.
- Run `firebase deploy --only functions` and watch for TypeScript compile errors before the deploy starts.

**Webhook returns 401 on every call:**
- The Hottok stored in `functions.config().hotmart.hottok` doesn't match the one Hotmart sends.
- Re-run `firebase functions:config:set hotmart.hottok="CORRECT_VALUE"` and redeploy.

**Credits not incrementing after B2C purchase:**
- Check `webhook_events` — if the event `result` is `"error"`, read `errorMessage`.
- Check `audit_logs` for `webhook_invalid` with `reason: "unknown_product"` — the product ID in Hotmart may not match the `plans` collection.

**Scheduled function not running:**
- Cloud Scheduler requires the Blaze plan. On Spark, the function will deploy but never fire.
- Verify in Cloud Scheduler console that the job exists and its last run shows success.

**TypeScript compile errors:**
```bash
cd functions && npm run build 2>&1 | head -40
```
Fix all errors before deploying — a partial deploy may leave inconsistent function versions.
