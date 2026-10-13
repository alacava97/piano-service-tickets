import { addDoc, collection, getDocs as firestoreGetDocs, serverTimestamp, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';


import { traceFirestoreRead } from './firestoreDiagnostics';
const getDocs = (reference) => traceFirestoreRead('getDocs', reference, () => firestoreGetDocs(reference));
const DEFAULT_LOCATIONS = ['Waltham', 'Newton'];

export async function getLocations() {
  const snapshot = await getDocs(collection(db, 'locations'));
  let locations = snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((location) => location.name);

  if (!locations.length) {
    const documents = await Promise.all(
      DEFAULT_LOCATIONS.map((name) =>
        addDoc(collection(db, 'locations'), { name, createdAt: serverTimestamp() })
      )
    );

    locations = documents.map((document, index) => ({
      id: document.id,
      name: DEFAULT_LOCATIONS[index],
    }));
  }

  return locations.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createLocation(name) {
  const document = await addDoc(collection(db, 'locations'), {
    name,
    createdAt: serverTimestamp(),
  });
  return { id: document.id, name };
}

export async function updateLocation(locationId, name) {
  await updateDoc(doc(db, 'locations', locationId), { name });
}

export async function deleteLocation(locationId) {
  await deleteDoc(doc(db, 'locations', locationId));
}

export async function setLocationActive(locationId, active) {
  await updateDoc(doc(db, 'locations', locationId), { active });
}
