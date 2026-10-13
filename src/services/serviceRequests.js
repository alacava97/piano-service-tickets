import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';

function mapSnapshot(snapshot) {
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

async function internalGetServiceRequestsWithDetails() {
  const [pianoSnapshot, requestSnapshot, technicianSnapshot] = await Promise.all([
    getDocs(collection(db, 'pianos')),
    getDocs(collection(db, 'serviceRequests')),
    getDocs(collection(db, 'technicians')),
  ]);

  const pianos = mapSnapshot(pianoSnapshot);
  const requests = await Promise.all(
    mapSnapshot(requestSnapshot).map(async (request) => {
      const [timeSnapshot, updateSnapshot] = await Promise.all([
        getDocs(collection(db, 'serviceRequests', request.id, 'timeEntries')),
        getDocs(collection(db, 'serviceRequests', request.id, 'updates')),
      ]);

      return {
        ...request,
        timeEntries: mapSnapshot(timeSnapshot),
        updates: mapSnapshot(updateSnapshot),
      };
    })
  );

  const technicians = mapSnapshot(technicianSnapshot)
    .filter((technician) => technician.active !== false)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

  return { pianos, requests, technicians };
}

async function internalGetServiceRequests() {
  const snapshot = await getDocs(collection(db, 'serviceRequests'));
  return mapSnapshot(snapshot);
}

async function internalAddRequestUpdate(requestId, { dueDate, note }) {
  await addDoc(collection(db, 'serviceRequests', requestId, 'updates'), {
    dueDate,
    note,
    createdAt: serverTimestamp(),
  });
}

async function internalCreateServiceRequests({ pianoId, serviceTypes, dueDate, priority, notes, requestConfirmationEmail }) {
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

async function internalClearServiceRequest(request, entry) {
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

async function internalLogServiceTime(requestId, entry) {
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

async function internalReopenServiceRequest(request) {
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

async function internalUpdateServiceRequest(request, updates) {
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

async function internalDeleteServiceRequest(request) {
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


// Centralize Firestore diagnostics so missing documents and other database failures
// are visible in the browser console while preserving the original error for the UI.
async function withDatabaseErrorLogging(operation, callback) {
  try {
    return await callback();
  } catch (error) {
    const code = error?.code ?? 'unknown';
    if (code === 'not-found' || /does not exist|not found/i.test(error?.message ?? '')) {
      console.error(`[Firestore] Expected resource is missing during ${operation}.`, { code, error });
    } else {
      console.error(`[Firestore] Database operation failed: ${operation}.`, { code, error });
    }
    throw error;
  }
}

export function getServiceRequestsWithDetails() {
  return withDatabaseErrorLogging('load service requests and related resources', () => internalGetServiceRequestsWithDetails());
}
export function getServiceRequests() {
  return withDatabaseErrorLogging('load service requests', () => internalGetServiceRequests());
}
export function addRequestUpdate(requestId, update) {
  return withDatabaseErrorLogging(`add update to service request ${requestId}`, () => internalAddRequestUpdate(requestId, update));
}
export function createServiceRequests(input) {
  return withDatabaseErrorLogging('create service requests', () => internalCreateServiceRequests(input));
}
export function clearServiceRequest(request, entry) {
  return withDatabaseErrorLogging(`clear service request ${request?.id ?? 'unknown'}`, () => internalClearServiceRequest(request, entry));
}
export function logServiceTime(requestId, entry) {
  return withDatabaseErrorLogging(`log service time for request ${requestId}`, () => internalLogServiceTime(requestId, entry));
}
export function reopenServiceRequest(request) {
  return withDatabaseErrorLogging(`reopen service request ${request?.id ?? 'unknown'}`, () => internalReopenServiceRequest(request));
}
export function updateServiceRequest(request, updates) {
  return withDatabaseErrorLogging(`update service request ${request?.id ?? 'unknown'}`, () => internalUpdateServiceRequest(request, updates));
}
export function deleteServiceRequest(request) {
  return withDatabaseErrorLogging(`delete service request ${request?.id ?? 'unknown'}`, () => internalDeleteServiceRequest(request));
}
