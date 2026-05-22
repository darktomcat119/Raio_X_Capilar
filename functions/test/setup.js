const admin = require('firebase-admin');

// Initialize the Firebase emulator environment
process.env.FIRESTORE_EMULATOR_HOST = 'localhost:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = 'localhost:9099';
process.env.FIREBASE_FUNCTIONS_EMULATOR_HOST = 'localhost:5001';
process.env.GCLOUD_PROJECT = 'demo-raioxcapilar';

// Set the functions config for tests
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'demo-raioxcapilar' });

if (!admin.apps.length) {
  admin.initializeApp({ projectId: 'demo-raioxcapilar' });
}

// Mock functions.config() to return test hottok
const functions = require('firebase-functions');
// Override config before tests load
const originalConfig = functions.config;
functions.config = () => ({
  hotmart: { hottok: 'test-hottok' },
  ...originalConfig(),
});
