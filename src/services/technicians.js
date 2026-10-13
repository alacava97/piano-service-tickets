import { addDoc, collection, doc, getDocs as firestoreGetDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';


import { traceFirestoreRead } from './firestoreDiagnostics';
const getDocs = (reference) => traceFirestoreRead('getDocs', reference, () => firestoreGetDocs(reference));
export async function getActiveTechnicians() {
  const snapshot = await getDocs(collection(db, 'technicians'));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((technician) => technician.active !== false)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function createTechnician(name, email) {
  const document = await addDoc(collection(db, 'technicians'), {
    name,
    email,
    active: true,
    createdAt: serverTimestamp(),
  });

  return { id: document.id, name, email, active: true, createdAt: null };
}

export async function deactivateTechnician(technicianId) {
  await updateDoc(doc(db, 'technicians', technicianId), { active: false });
}
