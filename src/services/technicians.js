import { addDoc, collection, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

export async function getActiveTechnicians() {
  const snapshot = await getDocs(collection(db, 'technicians'));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((technician) => technician.active !== false)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function createTechnician(name, email, receiveRequestEmails = false) {
  const document = await addDoc(collection(db, 'technicians'), {
    name,
    email,
    receiveRequestEmails: Boolean(receiveRequestEmails),
    active: true,
    createdAt: serverTimestamp(),
  });

  return { id: document.id, name, email, receiveRequestEmails: Boolean(receiveRequestEmails), active: true, createdAt: null };
}

export async function updateTechnician(technicianId, { name, email, receiveRequestEmails }) {
  await updateDoc(doc(db, 'technicians', technicianId), {
    name: String(name).trim(),
    email: String(email).trim(),
    receiveRequestEmails: Boolean(receiveRequestEmails),
  });
}

export async function deactivateTechnician(technicianId) {
  await updateDoc(doc(db, 'technicians', technicianId), { active: false });
}
