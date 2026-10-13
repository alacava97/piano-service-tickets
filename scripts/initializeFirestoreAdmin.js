import fs from 'node:fs';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

// Run with GOOGLE_APPLICATION_CREDENTIALS pointing to a service-account JSON
// whose service account has appropriate Firestore access. Never commit that file.
function readEnvFile(path) {
  if (!fs.existsSync(path)) return {};
  return Object.fromEntries(
    fs.readFileSync(path, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith('#') && line.includes('='))
      .map((line) => {
        const index = line.indexOf('=');
        return [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1')];
      })
  );
}

const env = { ...readEnvFile('.env'), ...process.env };
const projectId = env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || env.VITE_FIREBASE_PROJECT_ID;
if (!projectId) {
  console.error('Missing project ID. Set GOOGLE_CLOUD_PROJECT or VITE_FIREBASE_PROJECT_ID in .env.');
  process.exit(1);
}
if (!env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error('Missing GOOGLE_APPLICATION_CREDENTIALS. Download a service-account key from Firebase Console > Project settings > Service accounts, save it locally, and set this variable to its path.');
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore();
const demoMode = process.argv.includes('--demo');

async function ensureDocument(path, data) {
  const ref = db.doc(path);
  const snapshot = await ref.get();
  if (snapshot.exists) {
    console.log(`Exists: ${path} (left unchanged)`);
    return;
  }
  await ref.create(data);
  console.log(`Created: ${path}`);
}

async function ensureDefaultLocations() {
  const snapshot = await db.collection('locations').get();
  const names = new Set(snapshot.docs.map((item) => item.get('name')).filter(Boolean));
  for (const name of ['Waltham', 'Newton']) {
    if (names.has(name)) {
      console.log(`Exists: locations / ${name} (left unchanged)`);
      continue;
    }
    await db.collection('locations').add({ name, active: true, createdAt: FieldValue.serverTimestamp() });
    console.log(`Created default location: ${name}`);
  }
}

async function seedDemoData() {
  const pianoId = 'seed-demo-piano-001';
  const technicianId = 'seed-demo-technician-001';
  const requestId = 'seed-demo-request-001';
  await ensureDocument(`pianos/${pianoId}`, {
    make: 'Demo Piano Co.', model: 'Demo Grand', serialNumber: 'DEMO-001',
    location: 'Waltham', status: 'active', createdAt: FieldValue.serverTimestamp(), seedData: true,
  });
  await ensureDocument(`technicians/${technicianId}`, {
    name: 'Demo Technician', email: 'demo-technician@example.invalid',
    active: true, createdAt: FieldValue.serverTimestamp(), seedData: true,
  });
  await ensureDocument(`serviceRequests/${requestId}`, {
    pianoId, serviceType: 'Tuning', otherServiceType: '', dueDate: '2099-01-01',
    priority: 1, notes: 'DEMO DATA — safe to delete after validating the app.',
    requestConfirmationEmail: false, status: 'open', createdAt: FieldValue.serverTimestamp(), seedData: true,
  });
  await ensureDocument(`activeServiceRequests/${pianoId}__Tuning`, {
    requestId, pianoId, serviceType: 'Tuning', createdAt: FieldValue.serverTimestamp(), seedData: true,
  });
  await ensureDocument(`serviceRequests/${requestId}/timeEntries/seed-demo-time-001`, {
    hours: 1, technicianId, workedAt: '2099-01-01', serviceNotes: 'Demo time entry',
    loggedAt: FieldValue.serverTimestamp(), seedData: true,
  });
  await ensureDocument(`serviceRequests/${requestId}/updates/seed-demo-update-001`, {
    dueDate: '2099-01-01', note: 'Demo request update',
    createdAt: FieldValue.serverTimestamp(), seedData: true,
  });
  console.log('Demo documents are marked seedData: true. Remove them before production use.');
}

try {
  console.log(`Initializing Firestore structure for project: ${projectId}`);
  await ensureDocument('settings/serviceRequests', {
    defaultDueDays: 7, updatedAt: FieldValue.serverTimestamp(),
  });
  await ensureDefaultLocations();
  if (demoMode) await seedDemoData();
  else console.log('Skipped demo records. Use --demo only for a development/test project.');
  console.log('Firestore initialization complete.');
} catch (error) {
  console.error('Firestore initialization failed:', error?.code ?? '', error?.message ?? error);
  process.exitCode = 1;
}
