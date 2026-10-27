import { collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { defaultServiceTypeSettings } from '../constants/serviceTypes';

export async function getServiceRequestSettings() {
  const snapshot = await getDoc(doc(db, 'settings', 'serviceRequests'));
  return snapshot.exists() ? snapshot.data() : {};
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
}

export async function saveDefaultDueDays(days) {
  await setDoc(
    doc(db, 'settings', 'serviceRequests'),
    { defaultDueDays: days },
    { merge: true }
  );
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
  const [pianoSnapshot, requestSnapshot] = await Promise.all([
    getDocs(query(collection(db, 'pianos'), where('location', '==', locationName))),
    getDocs(collection(db, 'serviceRequests')),
  ]);

  const pianoIds = new Set(pianoSnapshot.docs.map((item) => item.id));

  return requestSnapshot.docs.some((item) => pianoIds.has(item.data().pianoId));
}
