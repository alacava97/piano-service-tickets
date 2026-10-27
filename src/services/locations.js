import { addDoc, collection, getDocs, serverTimestamp, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';

const REFERENCE_CACHE_TTL_MS = 5 * 60 * 1000;
let locationsCache = null;
let locationsLoadedAt = 0;
let locationsPromise = null;

function invalidateLocationsCache() {
  locationsCache = null;
  locationsLoadedAt = 0;
  locationsPromise = null;
}

export async function getLocations({ forceRefresh = false } = {}) {
  if (forceRefresh) invalidateLocationsCache();
  if (locationsCache && Date.now() - locationsLoadedAt < REFERENCE_CACHE_TTL_MS) return locationsCache.map((item) => ({ ...item }));
  if (locationsCache) invalidateLocationsCache();
  if (!locationsPromise) {
    locationsPromise = getDocs(collection(db, 'locations'))
      .then((snapshot) => snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((location) => location.name)
        .sort((a, b) => a.name.localeCompare(b.name)))
      .then((items) => {
        locationsCache = items;
        locationsLoadedAt = Date.now();
        return items;
      })
      .catch((error) => {
        locationsPromise = null;
        throw error;
      });
  }
  return (await locationsPromise).map((item) => ({ ...item }));
}

export async function createLocation(name, gazelleClient = null) {
  const document = await addDoc(collection(db, 'locations'), {
    name,
    ...(gazelleClient ? { gazelleClientId: gazelleClient.id, gazelleClientName: gazelleClient.name } : {}),
    createdAt: serverTimestamp(),
  });
  invalidateLocationsCache();
  return { id: document.id, name, ...(gazelleClient ? { gazelleClientId: gazelleClient.id, gazelleClientName: gazelleClient.name } : {}) };
}

export async function updateLocation(locationId, name, gazelleClient = null) {
  await updateDoc(doc(db, 'locations', locationId), {
    name,
    gazelleClientId: gazelleClient?.id || '',
    gazelleClientName: gazelleClient?.name || '',
  });
  invalidateLocationsCache();
}

export async function deleteLocation(locationId) {
  await deleteDoc(doc(db, 'locations', locationId));
  invalidateLocationsCache();
}

export async function setLocationActive(locationId, active) {
  await updateDoc(doc(db, 'locations', locationId), { active });
  invalidateLocationsCache();
}
