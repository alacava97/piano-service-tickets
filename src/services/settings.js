import { collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch, documentId } from 'firebase/firestore';
import { db } from '../firebase';
import { defaultServiceTypeSettings } from '../constants/serviceTypes';

let serviceRequestSettingsCache = null;
let serviceRequestSettingsPromise = null;

export async function getServiceRequestSettings({ forceRefresh = false } = {}) {
  if (forceRefresh) {
    serviceRequestSettingsCache = null;
    serviceRequestSettingsPromise = null;
  }
  if (serviceRequestSettingsCache) return { ...serviceRequestSettingsCache };
  if (!serviceRequestSettingsPromise) {
    serviceRequestSettingsPromise = getDoc(doc(db, 'settings', 'serviceRequests'))
      .then((snapshot) => {
        serviceRequestSettingsCache = snapshot.exists() ? snapshot.data() : {};
        return serviceRequestSettingsCache;
      })
      .catch((error) => {
        serviceRequestSettingsPromise = null;
        throw error;
      });
  }
  return { ...(await serviceRequestSettingsPromise) };
}

function invalidateServiceRequestSettingsCache() {
  serviceRequestSettingsCache = null;
  serviceRequestSettingsPromise = null;
}

export async function getServiceTypes() {
  const settings = await getServiceRequestSettings();
  const configured = settings.serviceTypes;
  return Array.isArray(configured) && configured.length
    ? configured.map((item) => ({
        name: String(item.name || ''),
        category: ['Tech', 'Case', 'Other'].includes(item.category) ? item.category : 'Other',
        isTuning: item.isTuning === true,
        triggerMultiple: item.triggerMultiple === true || (item.triggerMultiple === undefined && Array.isArray(item.triggers) && item.triggers.length > 0),
        triggers: Array.isArray(item.triggers) ? item.triggers.filter((name) => typeof name === 'string') : [],
      })).filter((item) => item.name)
    : defaultServiceTypeSettings.map((item) => ({ ...item, triggers: [...item.triggers] }));
}

export async function saveServiceTypes(serviceTypes) {
  await setDoc(
    doc(db, 'settings', 'serviceRequests'),
    { serviceTypes },
    { merge: true }
  );
  invalidateServiceRequestSettingsCache();
}

export async function saveDefaultDueDays(days) {
  await setDoc(
    doc(db, 'settings', 'serviceRequests'),
    { defaultDueDays: days },
    { merge: true }
  );
  invalidateServiceRequestSettingsCache();
}

export async function renamePianoLocation(oldName, newName) {
  const snapshot = await getDocs(query(collection(db, 'pianos'), where('location', '==', oldName)));
  if (snapshot.empty) return;

  // Firestore batches are limited to 500 writes. Chunk larger location changes
  // so the operation stays reliable without scanning unrelated piano records.
  for (let offset = 0; offset < snapshot.docs.length; offset += 450) {
    const batch = writeBatch(db);
    snapshot.docs.slice(offset, offset + 450)
      .forEach((item) => batch.update(item.ref, { location: newName }));
    await batch.commit();
  }
}

export async function locationHasServiceRequests(locationName) {
  const pianoSnapshot = await getDocs(
    query(collection(db, 'pianos'), where('location', '==', locationName))
  );
  const pianoIds = pianoSnapshot.docs.map((item) => item.id);
  if (!pianoIds.length) return false;

  // Query requests only for pianos at this location instead of scanning the
  // entire request collection. Stop as soon as any matching request is found.
  for (let offset = 0; offset < pianoIds.length; offset += 30) {
    const ids = pianoIds.slice(offset, offset + 30);
    const requests = await getDocs(query(
      collection(db, 'serviceRequests'),
      where('pianoId', 'in', ids)
    ));
    if (!requests.empty) return true;
  }
  return false;
}
