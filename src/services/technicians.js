import { addDoc, collection, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

const REFERENCE_CACHE_TTL_MS = 5 * 60 * 1000;
let activeTechniciansCache = null;
let activeTechniciansLoadedAt = 0;
let activeTechniciansPromise = null;

function invalidateTechniciansCache() {
  activeTechniciansCache = null;
  activeTechniciansLoadedAt = 0;
  activeTechniciansPromise = null;
}

export async function getActiveTechnicians({ forceRefresh = false } = {}) {
  if (forceRefresh) invalidateTechniciansCache();
  if (activeTechniciansCache && Date.now() - activeTechniciansLoadedAt < REFERENCE_CACHE_TTL_MS) return activeTechniciansCache.map((item) => ({ ...item }));
  if (activeTechniciansCache) invalidateTechniciansCache();
  if (!activeTechniciansPromise) {
    activeTechniciansPromise = getDocs(collection(db, 'technicians'))
      .then((snapshot) => snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((technician) => technician.active !== false)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))))
      .then((items) => {
        activeTechniciansCache = items;
        activeTechniciansLoadedAt = Date.now();
        return items;
      })
      .catch((error) => {
        activeTechniciansPromise = null;
        throw error;
      });
  }
  return (await activeTechniciansPromise).map((item) => ({ ...item }));
}

export async function getInactiveTechnicians({ forceRefresh = false } = {}) {
  const snapshot = await getDocs(collection(db, 'technicians'));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((technician) => technician.active === false)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function reactivateTechnician(technicianId) {
  await updateDoc(doc(db, 'technicians', technicianId), { active: true });
  invalidateTechniciansCache();
}

export async function createTechnician(name, email, receiveRequestEmails = false) {
  const document = await addDoc(collection(db, 'technicians'), {
    name,
    email,
    receiveRequestEmails: Boolean(receiveRequestEmails),
    active: true,
    createdAt: serverTimestamp(),
  });

  invalidateTechniciansCache();
  return { id: document.id, name, email, receiveRequestEmails: Boolean(receiveRequestEmails), active: true, createdAt: null };
}

export async function updateTechnician(technicianId, { name, email, receiveRequestEmails }) {
  await updateDoc(doc(db, 'technicians', technicianId), {
    name: String(name).trim(),
    email: String(email).trim(),
    receiveRequestEmails: Boolean(receiveRequestEmails),
  });
  invalidateTechniciansCache();
}

export async function deactivateTechnician(technicianId) {
  await updateDoc(doc(db, 'technicians', technicianId), { active: false });
  invalidateTechniciansCache();
}
