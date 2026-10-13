import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

/**
 * Initializes the Firestore documents required by Piano Service Tickets.
 *
 * By default this creates the settings document and the app's default locations.
 * Firestore has no operation to create an empty collection: other collections
 * appear when the app writes its first real document. Pass --demo to create
 * clearly named sample records for pianos, technicians, service requests,
 * active-request locks, and request subcollections.
 *
 * Reads .env using the same VITE_FIREBASE_* values as the Vite app.
 */

function readEnvFile(path) {
  if (!fs.existsSync(path)) return {};
  return Object.fromEntries(
    fs.readFileSync(path, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith('#') && line.includes('='))
      .map((line) => {
        const index = line.indexOf('=');
        const key = line.slice(0, index).trim();
        const value = line.slice(index + 1).trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
        return [key, value];
      })
  );
}

const env = { ...readEnvFile('.env'), ...process.env };
const projectId = env.VITE_FIREBASE_PROJECT_ID;

if (!projectId) {
  console.error('Missing VITE_FIREBASE_PROJECT_ID. Configure the Firebase VITE_* values in .env.');
  process.exit(1);
}

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const demoMode = process.argv.includes('--demo');

async function ensureDocument(path, data) {
  const reference = doc(db, path);
  const snapshot = await getDoc(reference);
  if (snapshot.exists()) {
    console.log(`Exists: ${path} (left unchanged)`);
    return false;
  }
  await setDoc(reference, data);
  console.log(`Created: ${path}`);
  return true;
}

async function ensureDefaultLocations() {
  const snapshot = await getDocs(collection(db, 'locations'));
  const existingNames = new Set(snapshot.docs.map((item) => item.data().name).filter(Boolean));
  for (const name of ['Waltham', 'Newton']) {
    if (existingNames.has(name)) {
      console.log(`Exists: locations / ${name} (left unchanged)`);
      continue;
    }
    await setDoc(doc(collection(db, 'locations')), {
      name,
      active: true,
      createdAt: serverTimestamp(),
    });
    console.log(`Created default location: ${name}`);
  }
}

async function seedDemoData() {
  // Stable IDs make this safe to re-run. Existing demo documents are not overwritten.
  const pianoRef = doc(db, 'pianos', 'seed-demo-piano-001');
  await ensureDocument('pianos/seed-demo-piano-001', {
    make: 'Demo Piano Co.',
    model: 'Demo Grand',
    serialNumber: 'DEMO-001',
    location: 'Waltham',
    status: 'active',
    createdAt: serverTimestamp(),
    seedData: true,
  });

  await ensureDocument('technicians/seed-demo-technician-001', {
    name: 'Demo Technician',
    email: 'demo-technician@example.invalid',
    active: true,
    createdAt: serverTimestamp(),
    seedData: true,
  });

  const requestId = 'seed-demo-request-001';
  const requestPath = `serviceRequests/${requestId}`;
  await ensureDocument(requestPath, {
    pianoId: pianoRef.id,
    serviceType: 'Tuning',
    otherServiceType: '',
    dueDate: '2099-01-01',
    priority: 1,
    notes: 'DEMO DATA — safe to delete after validating the app.',
    requestConfirmationEmail: false,
    status: 'open',
    createdAt: serverTimestamp(),
    seedData: true,
  });

  await ensureDocument('activeServiceRequests/seed-demo-piano-001__Tuning', {
    requestId,
    pianoId: pianoRef.id,
    serviceType: 'Tuning',
    createdAt: serverTimestamp(),
    seedData: true,
  });

  await ensureDocument(`${requestPath}/timeEntries/seed-demo-time-001`, {
    hours: 1,
    technicianId: 'seed-demo-technician-001',
    workedAt: '2099-01-01',
    serviceNotes: 'Demo time entry',
    loggedAt: serverTimestamp(),
    seedData: true,
  });

  await ensureDocument(`${requestPath}/updates/seed-demo-update-001`, {
    dueDate: '2099-01-01',
    note: 'Demo request update',
    createdAt: serverTimestamp(),
    seedData: true,
  });

  console.log('Demo documents are marked with seedData: true. Remove them before production use.');
}

try {
  console.log(`Initializing Firestore structure for project: ${projectId}`);
  await ensureDocument('settings/serviceRequests', {
    defaultDueDays: 7,
    updatedAt: serverTimestamp(),
  });
  await ensureDefaultLocations();

  if (demoMode) {
    await seedDemoData();
  } else {
    console.log('Skipped demo records. Run with --demo only if you want sample pianos, technician, and ticket data.');
  }

  console.log('Firestore initialization complete.');
} catch (error) {
  console.error('Firestore initialization failed:', error?.code ?? '', error?.message ?? error);
  process.exitCode = 1;
} finally {
  // Firebase Web SDK has no explicit app shutdown requirement for this short script.
}
