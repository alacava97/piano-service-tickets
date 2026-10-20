import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  query,
  runTransaction,
  where,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';

function mapSnapshot(snapshot) {
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

export async function getTickets() {
  const [pianoSnapshot, ticketSnapshot] = await Promise.all([
    getDocs(collection(db, 'pianos')),
    getDocs(collection(db, 'serviceRequests')),
  ]);

  const pianos = new Map(mapSnapshot(pianoSnapshot).map((piano) => [piano.id, piano]));

  return Promise.all(
    mapSnapshot(ticketSnapshot).map(async (ticket) => {
      const [timeSnapshot, updateSnapshot] = await Promise.all([
        getDocs(collection(db, 'serviceRequests', ticket.id, 'timeEntries')),
        getDocs(collection(db, 'serviceRequests', ticket.id, 'updates')),
      ]);

      return {
        ...ticket,
        piano: pianos.get(ticket.pianoId) || null,
        timeEntries: mapSnapshot(timeSnapshot),
        updates: mapSnapshot(updateSnapshot),
      };
    })
  );
}

export async function getOpenTicketsForPiano(pianoId) {
  if (!pianoId) return [];

  const snapshot = await getDocs(
    query(collection(db, 'activeServiceRequests'), where('pianoId', '==', pianoId))
  );

  const tickets = await Promise.all(
    snapshot.docs.map(async (item) => {
      const { requestId } = item.data();
      const ticketSnapshot = await getDoc(doc(db, 'serviceRequests', requestId));
      return ticketSnapshot.exists()
        ? { id: ticketSnapshot.id, ...ticketSnapshot.data() }
        : null;
    })
  );

  return tickets.filter(Boolean);
}

export async function addTicketUpdate(ticketId, { dueDate, note, submitterName }) {
  await addDoc(collection(db, 'serviceRequests', ticketId, 'updates'), {
    dueDate,
    note,
    submitterName: submitterName?.trim() || '',
    createdAt: serverTimestamp(),
  });
}

export async function createTickets({
  pianoId,
  serviceTypes,
  dueDate,
  priority,
  notes,
  submitterName,
  requestConfirmationEmail,
  serviceTypeSettings = [],
}) {
  const ticketRefs = serviceTypes.map(() => doc(collection(db, 'serviceRequests')));
  const tuningServiceTypes = serviceTypes.filter((serviceType) =>
    serviceTypeSettings.find((item) => item.name === serviceType)?.isTuning ||
    (!serviceTypeSettings.length && serviceType === 'Tuning')
  );
  const lockRefs = tuningServiceTypes.map((serviceType) =>
    doc(db, 'activeServiceRequests', `${pianoId}__${serviceType}`)
  );

  await runTransaction(db, async (transaction) => {
    const lockSnapshots = await Promise.all(lockRefs.map((lockRef) => transaction.get(lockRef)));

    if (lockSnapshots.some((lockSnapshot) => lockSnapshot.exists())) {
      throw new Error(
        'An active tuning request already exists for this piano. Please add a note or additional due date to the existing request instead.'
      );
    }

    serviceTypes.forEach((serviceType, index) => {
      transaction.set(ticketRefs[index], {
        pianoId,
        serviceType,
        isTuning: serviceTypeSettings.find((item) => item.name === serviceType)?.isTuning === true || (!serviceTypeSettings.length && serviceType === 'Tuning'),
        serviceCategory: serviceTypeSettings.find((item) => item.name === serviceType)?.category || 'Other',
        otherServiceType: '',
        dueDate,
        priority: Number(priority),
        notes,
        submitterName: submitterName?.trim() || '',
        requestConfirmationEmail,
        status: 'open',
        createdAt: serverTimestamp(),
      });

      if (tuningServiceTypes.includes(serviceType)) {
        const lockRef = doc(db, 'activeServiceRequests', `${pianoId}__${serviceType}`);
        transaction.set(lockRef, {
          requestId: ticketRefs[index].id,
          pianoId,
          serviceType,
          createdAt: serverTimestamp(),
        });
      }
    });
  });

  return serviceTypes.map((serviceType, index) => ({
    id: ticketRefs[index].id,
    pianoId,
    serviceType,
    status: 'open',
  }));
}

export async function clearTicket(ticket, entry) {
  const batch = writeBatch(db);
  const ticketRef = doc(db, 'serviceRequests', ticket.id);
  const entryRef = entry
    ? doc(collection(db, 'serviceRequests', ticket.id, 'timeEntries'))
    : null;

  if (entry) {
    batch.set(entryRef, {
      hours: entry.hours,
      technicianId: entry.technicianId,
      workedAt: entry.workedAt,
      serviceNotes: entry.serviceNotes,
      loggedAt: serverTimestamp(),
    });
  }

  batch.update(ticketRef, {
    status: 'cleared',
    clearedAt: serverTimestamp(),
  });

  await batch.commit();

  return entry
    ? {
        id: entryRef.id,
        hours: entry.hours,
        technicianId: entry.technicianId,
        workedAt: entry.workedAt,
        serviceNotes: entry.serviceNotes,
      }
    : null;
}

export async function logTicketTime(ticketId, entry) {
  const entryRef = await addDoc(
    collection(db, 'serviceRequests', ticketId, 'timeEntries'),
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

export async function reopenTicket(ticket) {
  await runTransaction(db, async (transaction) => {
    if (ticket.isTuning === true || ticket.serviceType === 'Tuning') {
      const lockRef = doc(
        db,
        'activeServiceRequests',
        `${ticket.pianoId}__${ticket.serviceType}`
      );
      const lockSnapshot = await transaction.get(lockRef);

      if (lockSnapshot.exists()) {
        throw new Error('Another active tuning request already exists for this piano.');
      }

      transaction.set(lockRef, {
        requestId: ticket.id,
        pianoId: ticket.pianoId,
        serviceType: ticket.serviceType,
        createdAt: serverTimestamp(),
      });
    }

    transaction.update(doc(db, 'serviceRequests', ticket.id), {
      status: 'open',
      clearedAt: null,
    });
  });
}

export async function updateTicket(ticket, updates) {
  const nextPianoId = updates.pianoId ?? ticket.pianoId;
  const nextServiceType = updates.serviceType ?? ticket.serviceType;

  await runTransaction(db, async (transaction) => {
    const oldIsTuning = ticket.status === 'open' && (ticket.isTuning === true || ticket.serviceType === 'Tuning');
    const newTypeConfig = updates.serviceType
      ? null
      : null;
    const newIsTuning = ticket.status === 'open' && (
      updates.isTuning === true ||
      (updates.isTuning === undefined && nextServiceType === ticket.serviceType && oldIsTuning) ||
      nextServiceType === 'Tuning'
    );

    const oldLockRef = oldIsTuning
      ? doc(db, 'activeServiceRequests', `${ticket.pianoId}__${ticket.serviceType}`)
      : null;
    const newLockRef = newIsTuning
      ? doc(db, 'activeServiceRequests', `${nextPianoId}__${nextServiceType}`)
      : null;

    if (newIsTuning && (!oldIsTuning || oldLockRef.path !== newLockRef.path)) {
      const lockSnapshot = await transaction.get(newLockRef);

      if (lockSnapshot.exists() && lockSnapshot.data().requestId !== ticket.id) {
        throw new Error(
          'Another active tuning request already exists for this piano.'
        );
      }

      transaction.set(newLockRef, {
        requestId: ticket.id,
        pianoId: nextPianoId,
        serviceType: nextServiceType,
        createdAt: serverTimestamp(),
      });
    }

    if (oldIsTuning && (!newIsTuning || oldLockRef.path !== newLockRef.path)) {
      transaction.delete(oldLockRef);
    }

    transaction.update(doc(db, 'serviceRequests', ticket.id), updates);
  });
}

export async function deleteTicket(ticket) {
  const timeSnapshot = await getDocs(
    collection(db, 'serviceRequests', ticket.id, 'timeEntries')
  );

  await Promise.all(timeSnapshot.docs.map((item) => deleteDoc(item.ref)));
  await deleteDoc(doc(db, 'serviceRequests', ticket.id));

  if (ticket.status === 'open' && (ticket.isTuning === true || ticket.serviceType === 'Tuning')) {
    await deleteDoc(
      doc(
        db,
        'activeServiceRequests',
        `${ticket.pianoId}__${ticket.serviceType}`
      )
    );
  }
}
