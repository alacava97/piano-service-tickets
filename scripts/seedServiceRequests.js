import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc, serverTimestamp } from 'firebase/firestore';

const env = Object.fromEntries(
  fs.readFileSync('.env', 'utf8')
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^"(.*)"$/, '$1')];
    })
);

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const requests = [
  {
    id: 'test-request-001',
    pianoId: 'test-piano-001',
    serviceType: 'Tuning',
    otherServiceType: '',
    dueDate: '2026-10-08',
    priority: 4,
    notes: 'Concert preparation tuning. Check pitch stability and make minor adjustments as needed.',
    requestConfirmationEmail: true,
    status: 'open',
  },
  {
    id: 'test-request-002',
    pianoId: 'test-piano-001',
    serviceType: 'Voicing',
    otherServiceType: '',
    dueDate: '2026-10-15',
    priority: 2,
    notes: 'Review treble voicing and even out the upper register before the next showroom event.',
    requestConfirmationEmail: false,
    status: 'open',
  },
  {
    id: 'test-request-003',
    pianoId: 'test-piano-003',
    serviceType: 'Repair',
    otherServiceType: '',
    dueDate: '2026-10-10',
    priority: 5,
    notes: 'Inspect bass strings and regulation. Piano is already flagged as needing repair.',
    requestConfirmationEmail: true,
    status: 'open',
  },
  {
    id: 'test-request-004',
    pianoId: 'test-piano-003',
    serviceType: 'Regulation',
    otherServiceType: '',
    dueDate: '2026-10-20',
    priority: 3,
    notes: 'Complete action and regulation assessment after repair work is evaluated.',
    requestConfirmationEmail: false,
    status: 'open',
  },
  {
    id: 'test-request-005',
    pianoId: 'test-piano-005',
    serviceType: 'Repair',
    otherServiceType: '',
    dueDate: '2026-10-12',
    priority: 5,
    notes: 'Evaluate restoration candidate and document recommended rebuilding work.',
    requestConfirmationEmail: true,
    status: 'open',
  },
  {
    id: 'test-request-006',
    pianoId: 'test-piano-007',
    serviceType: 'Case Cleaning',
    otherServiceType: '',
    dueDate: '2026-10-22',
    priority: 1,
    notes: 'Clean and polish the white case before the next showroom rotation.',
    requestConfirmationEmail: false,
    status: 'open',
  },
];

for (const request of requests) {
  await setDoc(doc(db, 'serviceRequests', request.id), {
    pianoId: request.pianoId,
    serviceType: request.serviceType,
    otherServiceType: request.otherServiceType,
    dueDate: request.dueDate,
    priority: request.priority,
    notes: request.notes,
    requestConfirmationEmail: request.requestConfirmationEmail,
    status: request.status,
    createdAt: serverTimestamp(),
  });
}

console.log(`Created/updated ${requests.length} sample service requests.`);
