import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDocs,
  documentId,
  query,
  where,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';

function mapSnapshot(snapshot) {
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

export async function getServiceRequestsWithDetails() {
  const [requestSnapshot, technicianSnapshot] = await Promise.all([
    getDocs(collection(db, 'serviceRequests')),
    getDocs(collection(db, 'technicians')),
  ]);
  const rawRequests = mapSnapshot(requestSnapshot);
  const pianoIds = [...new Set(rawRequests.map((request) => request.pianoId).filter((id) => id && !String(id).startsWith('gazelle__'))];
  const pianos = [];
  for (let offset = 0; offset < pianoIds.length; offset += 30) {
    const snapshot = await getDocs(query(collection(db, 'pianos'), where(documentId(), 'in', pianoIds.slice(offset, offset + 30))));
    pianos.push(...mapSnapshot(snapshot));
  }
  const requests = rawRequests.map((request) => ({
    ...request,
    timeEntries: [],
    updates: [],
    historyLoaded: false,
  }));
  const technicians = mapSnapshot(technicianSnapshot)
    .filter((technician) => technician.active !== false)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  return { pianos, requests, technicians };
}

export async function getServiceRequestHistory(requestId) {
  if (!requestId) return { timeEntries: [], updates: [] };
  const [timeSnapshot, updateSnapshot] = await Promise.all([
    getDocs(collection(db, 'serviceRequests', requestId, 'timeEntries')),
    getDocs(collection(db, 'serviceRequests', requestId, 'updates')),
  ]);
  return { timeEntries: mapSnapshot(timeSnapshot), updates: mapSnapshot(updateSnapshot) };
}

export async function getServiceRequests() {
  const snapshot = await getDocs(collection(db, 'serviceRequests'));
  return mapSnapshot(snapshot);
}

export async function addRequestUpdate(requestId, { dueDate, note }) {
  await addDoc(collection(db, 'serviceRequests', requestId, 'updates'), {
    dueDate,
    note,
    createdAt: serverTimestamp(),
  });
}

export async function createServiceRequests({ pianoId, serviceTypes, dueDate, priority, notes, requestConfirmationEmail }) {
  const requestRefs = serviceTypes.map(() => doc(collection(db, 'serviceRequests')));
  const lockRefs = serviceTypes.map((serviceType) =>
    doc(db, 'activeServiceRequests', `${pianoId}__${serviceType}`)
  );

  await runTransaction(db, async (transaction) => {
    const lockSnapshots = await Promise.all(lockRefs.map((lockRef) => transaction.get(lockRef)));

    if (lockSnapshots.some((lockSnapshot) => lockSnapshot.exists())) {
      throw new Error(
        'An active initial service request already exists for this piano. Please add a note or additional due date to the existing request instead.'
      );
    }

    serviceTypes.forEach((serviceType, index) => {
      const requestRef = requestRefs[index];
      const lockRef = lockRefs[index];

      transaction.set(requestRef, {
        pianoId,
        serviceType,
        otherServiceType: '',
        dueDate,
        priority: Number(priority),
        notes,
        requestConfirmationEmail,
        status: 'open',
        createdAt: serverTimestamp(),
      });

      transaction.set(lockRef, {
        requestId: requestRef.id,
        pianoId,
        serviceType,
        createdAt: serverTimestamp(),
      });
    });
  });

  return serviceTypes.map((serviceType, index) => ({
    id: requestRefs[index].id,
    pianoId,
    serviceType,
    status: 'open',
  }));
}

export async function clearServiceRequest(request, entry) {
  const batch = writeBatch(db);
  const requestRef = doc(db, 'serviceRequests', request.id);
  const entryRef = doc(collection(db, 'serviceRequests', request.id, 'timeEntries'));

  batch.set(entryRef, {
    hours: entry.hours,
    technicianId: entry.technicianId,
    workedAt: entry.workedAt,
    serviceNotes: entry.serviceNotes,
    loggedAt: serverTimestamp(),
  });

  batch.update(requestRef, {
    status: 'cleared',
    clearedAt: serverTimestamp(),
  });

  await batch.commit();

  return {
    id: entryRef.id,
    hours: entry.hours,
    technicianId: entry.technicianId,
    workedAt: entry.workedAt,
    serviceNotes: entry.serviceNotes,
  };
}

export async function logServiceTime(requestId, entry) {
  const entryRef = await addDoc(
    collection(db, 'serviceRequests', requestId, 'timeEntries'),
    {
      hours: entry.hours,
      technicianId: entry.technicianId,
      workedAt: entry.workedAt,
      serviceNotes: entry.serviceNotes,
      loggedAt: serverTimestamp(),
    }
  );

  return {
    id: entryRef.id,
    hours: entry.hours,
    technicianId: entry.technicianId,
    workedAt: entry.workedAt,
    serviceNotes: entry.serviceNotes,
  };
}

export async function reopenServiceRequest(request) {
  const lockRef = doc(
    db,
    'activeServiceRequests',
    `${request.pianoId}__${request.serviceType}`
  );

  await runTransaction(db, async (transaction) => {
    const lockSnapshot = await transaction.get(lockRef);

    if (lockSnapshot.exists()) {
      throw new Error(
        'Another active request already exists for this piano and service type.'
      );
    }

    transaction.update(doc(db, 'serviceRequests', request.id), {
      status: 'open',
      clearedAt: null,
    });

    transaction.set(lockRef, {
      requestId: request.id,
      pianoId: request.pianoId,
      serviceType: request.serviceType,
      createdAt: serverTimestamp(),
    });
  });
}

export async function updateServiceRequest(request, updates) {
  const nextPianoId = updates.pianoId ?? request.pianoId;
  const nextServiceType = updates.serviceType ?? request.serviceType;

  const oldLockRef = doc(
    db,
    'activeServiceRequests',
    `${request.pianoId}__${request.serviceType}`
  );
  const newLockRef = doc(
    db,
    'activeServiceRequests',
    `${nextPianoId}__${nextServiceType}`
  );

  await runTransaction(db, async (transaction) => {
    if (request.status === 'open' && oldLockRef.path !== newLockRef.path) {
      const lockSnapshot = await transaction.get(newLockRef);

      if (lockSnapshot.exists()) {
        throw new Error(
          'Another active request already exists for this piano and service type.'
        );
      }

      transaction.delete(oldLockRef);
      transaction.set(newLockRef, {
        requestId: request.id,
        pianoId: nextPianoId,
        serviceType: nextServiceType,
        createdAt: serverTimestamp(),
      });
    }

    transaction.update(doc(db, 'serviceRequests', request.id), updates);
  });
}

export async function deleteServiceRequest(request) {
  const timeSnapshot = await getDocs(
    collection(db, 'serviceRequests', request.id, 'timeEntries')
  );

  await Promise.all(timeSnapshot.docs.map((item) => deleteDoc(item.ref)));
  await deleteDoc(doc(db, 'serviceRequests', request.id));

  if (request.status === 'open') {
    await deleteDoc(
      doc(
        db,
        'activeServiceRequests',
        `${request.pianoId}__${request.serviceType}`
      )
    );
  }
}
