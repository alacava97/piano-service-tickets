import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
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
