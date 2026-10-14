import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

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
