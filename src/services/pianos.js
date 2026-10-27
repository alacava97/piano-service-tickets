import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

const PIANO_LIST_CACHE_TTL_MS = 2 * 60 * 1000;
let pianoListCache = null;
let pianoListLoadedAt = 0;
let pianoListPromise = null;

export function invalidatePianoListCache() {
  pianoListCache = null;
  pianoListLoadedAt = 0;
  pianoListPromise = null;
}

export async function getPianos({ forceRefresh = false } = {}) {
  if (forceRefresh) invalidatePianoListCache();
  if (pianoListCache && Date.now() - pianoListLoadedAt < PIANO_LIST_CACHE_TTL_MS) {
    return pianoListCache.map((piano) => ({ ...piano }));
  }
  if (pianoListCache) invalidatePianoListCache();

  if (!pianoListPromise) {
    pianoListPromise = getDocs(collection(db, 'pianos'))
      .then((snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
      .then((pianos) => {
        pianoListCache = pianos;
        pianoListLoadedAt = Date.now();
        return pianos;
      })
      .catch((error) => {
        pianoListPromise = null;
        throw error;
      });
  }

  return (await pianoListPromise).map((piano) => ({ ...piano }));
}

export async function getPianoById(pianoId) {
  if (!pianoId) return null;
  const snapshot = await getDoc(doc(db, 'pianos', pianoId));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function createPiano(piano) {
  const document = await addDoc(collection(db, 'pianos'), {
    ...piano,
    createdAt: serverTimestamp(),
  });
  invalidatePianoListCache();
  return { id: document.id, ...piano };
}

export async function updatePiano(pianoId, piano) {
  await updateDoc(doc(db, 'pianos', pianoId), piano);
  invalidatePianoListCache();
  return { id: pianoId, ...piano };
}

export async function deletePiano(pianoId) {
  await deleteDoc(doc(db, 'pianos', pianoId));
  invalidatePianoListCache();
}
