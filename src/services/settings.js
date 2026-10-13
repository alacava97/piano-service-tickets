import { collection, doc, getDoc as firestoreGetDoc, getDocs as firestoreGetDocs, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';


import { traceFirestoreRead } from './firestoreDiagnostics';
const getDocs = (reference) => traceFirestoreRead('getDocs', reference, () => firestoreGetDocs(reference));
const getDoc = (reference) => traceFirestoreRead('getDoc', reference, () => firestoreGetDoc(reference));
export async function getServiceRequestSettings() {
  const snapshot = await getDoc(doc(db, 'settings', 'serviceRequests'));
  return snapshot.exists() ? snapshot.data() : {};
}

export async function saveDefaultDueDays(days) {
  await setDoc(
    doc(db, 'settings', 'serviceRequests'),
    { defaultDueDays: days },
    { merge: true }
  );
}

export async function renamePianoLocation(oldName, newName) {
  const snapshot = await getDocs(collection(db, 'pianos'));
  const batch = writeBatch(db);

  snapshot.docs
    .filter((item) => item.data().location === oldName)
    .forEach((item) => batch.update(item.ref, { location: newName }));

  await batch.commit();
}

export async function locationHasServiceRequests(locationName) {
  const [pianoSnapshot, requestSnapshot] = await Promise.all([
    getDocs(collection(db, 'pianos')),
    getDocs(collection(db, 'serviceRequests')),
  ]);

  const pianoIds = new Set(
    pianoSnapshot.docs
      .filter((item) => item.data().location === locationName)
      .map((item) => item.id)
  );

  return requestSnapshot.docs.some((item) => pianoIds.has(item.data().pianoId));
}
