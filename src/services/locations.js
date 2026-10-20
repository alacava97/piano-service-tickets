import { addDoc, collection, getDocs, serverTimestamp, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';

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

export async function createLocation(name, gazelleClient = null) {
  const document = await addDoc(collection(db, 'locations'), {
    name,
    ...(gazelleClient ? { gazelleClientId: gazelleClient.id, gazelleClientName: gazelleClient.name } : {}),
    createdAt: serverTimestamp(),
  });
  return { id: document.id, name, ...(gazelleClient ? { gazelleClientId: gazelleClient.id, gazelleClientName: gazelleClient.name } : {}) };
}

export async function updateLocation(locationId, name, gazelleClient = null) {
  await updateDoc(doc(db, 'locations', locationId), {
    name,
    gazelleClientId: gazelleClient?.id || '',
    gazelleClientName: gazelleClient?.name || '',
  });
}

export async function deleteLocation(locationId) {
  await deleteDoc(doc(db, 'locations', locationId));
}

export async function setLocationActive(locationId, active) {
  await updateDoc(doc(db, 'locations', locationId), { active });
}
