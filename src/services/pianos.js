import { addDoc, collection, deleteDoc, doc, getDocs as firestoreGetDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';


import { traceFirestoreRead } from './firestoreDiagnostics';
const getDocs = (reference) => traceFirestoreRead('getDocs', reference, () => firestoreGetDocs(reference));
export async function getPianos() {
  const snapshot = await getDocs(collection(db, 'pianos'));
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

export async function createPiano(piano) {
  const document = await addDoc(collection(db, 'pianos'), {
    ...piano,
    createdAt: serverTimestamp(),
  });
  return { id: document.id, ...piano };
}

export async function updatePiano(pianoId, piano) {
  await updateDoc(doc(db, 'pianos', pianoId), piano);
  return { id: pianoId, ...piano };
}

export async function deletePiano(pianoId) {
  await deleteDoc(doc(db, 'pianos', pianoId));
}
