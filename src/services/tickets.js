import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDocs,
  getDoc,
  limit,
  orderBy,
  query,
  startAfter,
  runTransaction,
  where,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isTuningService } from '../constants/serviceTypes';
import { getLocations } from './locations';

function mapSnapshot(snapshot) {
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

function firstText(...values) {
  for (const value of values) {
    const text = value && typeof value === 'object'
      ? value.name || value.label || value.value
      : value;
    if (text !== undefined && text !== null && String(text).trim()) return String(text).trim();
  }
  return '';
}

function readGazelleClientId(piano) {
  const client = piano.client || piano.ownerClient || piano.privateClient || piano.customer || {};
  return String(
    piano.gazelleClientId || piano.clientId ||
    piano.client?.id || piano.client?.referenceId ||
    piano.owner?.id || piano.ownerClient?.id ||
    piano.customer?.id || piano.customerId ||
    piano.privateClient?.id || piano.company?.id ||
    client.id || client.referenceId || ''
  ).trim();
}

function normalizeCachedGazellePiano(ticketPianoId, gazelleId, data, locations) {
  const clientId = readGazelleClientId(data);
  const linkedLocation = locations.find((location) =>
    location.active !== false && String(location.gazelleClientId || '') === clientId
  );
  const client = data.client || data.ownerClient || data.privateClient || data.customer || {};

  return {
    id: ticketPianoId,
    source: 'gazelle',
    gazelleId: String(data.id || gazelleId),
    gazelleClientId: clientId,
    make: firstText(data.make, data.manufacturer, data.brand),
    model: firstText(data.model, data.modelName),
    serialNumber: firstText(data.serialNumber, data.serial, data.serialNo),
    name: firstText(data.name, data.displayName),
    location: linkedLocation?.name || linkedLocation?.gazelleClientName ||
      firstText(client.companyName, client.name, data.clientName),
    lastTuned: firstText(data.lastTuned, data.calculatedLastService, data.eventLastService, data.manualLastService),
    nextServiceDue: firstText(data.nextServiceOverride, data.calculatedNextService, data.nextServiceDue),
  };
}

async function hydrateTicketRecords(ticketRecords) {
  // Read only local piano records referenced by these requests.
  const localPianoIds = [...new Set(ticketRecords.map((ticket) => ticket.pianoId).filter(Boolean))]
    .filter((id) => !String(id).startsWith('gazelle__'));
  const pianos = new Map();
  const localPianoBatches = [];
  for (let offset = 0; offset < localPianoIds.length; offset += 30) {
    localPianoBatches.push(localPianoIds.slice(offset, offset + 30));
  }
  const localSnapshots = await Promise.all(localPianoBatches.map((ids) =>
    getDocs(query(collection(db, 'pianos'), where(documentId(), 'in', ids)))
  ));
  localSnapshots.forEach((snapshot) => {
    mapSnapshot(snapshot).forEach((piano) => pianos.set(piano.id, piano));
  });

  const missingPianoTickets = ticketRecords.filter((ticket) => ticket.pianoId && !pianos.has(ticket.pianoId));
  const gazelleIds = [...new Set(missingPianoTickets.map((ticket) =>
    String(ticket.pianoId).startsWith('gazelle__')
      ? String(ticket.pianoId).slice('gazelle__'.length)
      : String(ticket.pianoId)
  ).filter(Boolean))];
  const gazelleBatches = [];
  for (let offset = 0; offset < gazelleIds.length; offset += 30) {
    gazelleBatches.push(gazelleIds.slice(offset, offset + 30));
  }
  const gazelleBatchSnapshots = await Promise.all(gazelleBatches.map((ids) =>
    getDocs(query(collection(db, 'gazellePianosCache'), where(documentId(), 'in', ids)))
  ));
  const gazelleSnapshots = [];
  gazelleBatchSnapshots.forEach((snapshot, index) => {
    const ids = gazelleBatches[index];
    const found = new Map(snapshot.docs.map((item) => [item.id, item.data()]));
    ids.forEach((id) => gazelleSnapshots.push([id, found.get(id) || null]));
  });
  const gazelleCache = new Map(gazelleSnapshots);
  const locations = gazelleSnapshots.some(([, data]) => Boolean(data)) ? await getLocations() : [];
  const gazellePianos = new Map();
  missingPianoTickets.forEach((ticket) => {
    const gazelleId = String(ticket.pianoId).startsWith('gazelle__')
      ? String(ticket.pianoId).slice('gazelle__'.length)
      : String(ticket.pianoId);
    const cached = gazelleCache.get(gazelleId);
    if (cached) gazellePianos.set(ticket.pianoId, normalizeCachedGazellePiano(ticket.pianoId, gazelleId, cached, locations));
  });

  return ticketRecords.map((ticket) => ({
    ...ticket,
    piano: pianos.get(ticket.pianoId) || gazellePianos.get(ticket.pianoId) || null,
    timeEntries: [],
    updates: [],
  }));
}

// Active work is fetched separately from completed history and paginated so
// the initial list load stays bounded even if active work grows substantially.
export async function getOpenTicketsPage({ cursor = null, pageSize = 100, pianoId = null } = {}) {
  const constraints = [where('status', '==', 'open')];
  if (pianoId) constraints.push(where('pianoId', '==', pianoId));
  constraints.push(orderBy(documentId()));
  if (cursor) constraints.push(startAfter(cursor));
  constraints.push(limit(pageSize + 1));

  const snapshot = await getDocs(query(collection(db, 'serviceRequests'), ...constraints));
  const hasMore = snapshot.docs.length > pageSize;
  const pageDocs = hasMore ? snapshot.docs.slice(0, pageSize) : snapshot.docs;
  const tickets = await hydrateTicketRecords(mapSnapshot({ docs: pageDocs }));
  return {
    tickets,
    cursor: pageDocs.length ? pageDocs[pageDocs.length - 1] : cursor,
    hasMore,
  };
}

// Retain the unpaged helper for small, explicitly scoped callers only.
export async function getOpenTickets(pianoIds = []) {
  if (pianoIds.length > 30) {
    throw new Error('Open-ticket lookups must be scoped to one piano or paginated.');
  }
  const constraints = [where('status', '==', 'open')];
  if (pianoIds.length === 1) constraints.push(where('pianoId', '==', pianoIds[0]));
  else if (pianoIds.length > 1) constraints.push(where('pianoId', 'in', pianoIds));
  const snapshot = await getDocs(query(collection(db, 'serviceRequests'), ...constraints));
  return hydrateTicketRecords(mapSnapshot(snapshot));
}

// Load completed requests in small pages. Return the document snapshot as the
// cursor so the next button press starts after the last document already read.
export async function getCompletedTicketsPage({ cursor = null, pageSize = 25, pianoIds = [] } = {}) {
  const constraints = [where('status', '==', 'cleared')];
  if (pianoIds.length === 1) constraints.push(where('pianoId', '==', pianoIds[0]));
  else if (pianoIds.length > 1) constraints.push(where('pianoId', 'in', pianoIds.slice(0, 30)));
  constraints.push(orderBy(documentId()));
  if (cursor) constraints.push(startAfter(cursor));
  constraints.push(limit(pageSize + 1));

  const snapshot = await getDocs(query(collection(db, 'serviceRequests'), ...constraints));
  const hasMore = snapshot.docs.length > pageSize;
  const pageDocs = hasMore ? snapshot.docs.slice(0, pageSize) : snapshot.docs;
  const tickets = await hydrateTicketRecords(pageDocs.map((item) => ({ id: item.id, ...item.data() })));
  return {
    tickets,
    cursor: pageDocs.length ? pageDocs[pageDocs.length - 1] : cursor,
    hasMore,
  };
}

export async function getTicketHistory(ticketId) {
  if (!ticketId) return { timeEntries: [], updates: [] };
  const [timeSnapshot, updateSnapshot] = await Promise.all([
    getDocs(collection(db, 'serviceRequests', ticketId, 'timeEntries')),
    getDocs(collection(db, 'serviceRequests', ticketId, 'updates')),
  ]);
  return {
    timeEntries: mapSnapshot(timeSnapshot),
    updates: mapSnapshot(updateSnapshot),
  };
}

export async function getOpenTicketsForPiano(pianoId) {
  if (!pianoId) return [];
  // Query the source-of-truth request collection directly. Reading lock docs
  // and then dereferencing each request adds reads and can omit legacy requests
  // that predate activeServiceRequests locks.
  const snapshot = await getDocs(query(
    collection(db, 'serviceRequests'),
    where('pianoId', '==', pianoId),
    where('status', '==', 'open')
  ));
  return mapSnapshot(snapshot);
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
  submitterEmail,
  requestConfirmationEmail,
  serviceTypeSettings = [],
}) {
  const ticketRefs = serviceTypes.map(() => doc(collection(db, 'serviceRequests')));
  const tuningServiceTypes = serviceTypes.filter((serviceType) =>
    isTuningService({ serviceType }, serviceTypeSettings)
  );
  const lockRefs = tuningServiceTypes.map((serviceType) =>
    doc(db, 'activeServiceRequests', `${pianoId}__${serviceType}`)
  );

  const createdOrUpdated = new Map();

  await runTransaction(db, async (transaction) => {
    // Read all lock documents first, then read the request documents they reference.
    const lockSnapshots = await Promise.all(lockRefs.map((lockRef) => transaction.get(lockRef)));
    const owners = await Promise.all(lockSnapshots.map(async (snapshot) => {
      if (!snapshot.exists()) return null;
      const requestId = snapshot.data().requestId;
      if (!requestId) return { requestId: null, ref: null, snapshot: null };
      const ref = doc(db, 'serviceRequests', requestId);
      const requestSnapshot = await transaction.get(ref);
      return { requestId, ref, snapshot: requestSnapshot };
    }));

    const activeByType = new Map();
    tuningServiceTypes.forEach((serviceType, index) => {
      const lockSnapshot = lockSnapshots[index];
      const owner = owners[index];
      const active = owner?.snapshot?.exists() && owner.snapshot.data().status === 'open' &&
        (owner.snapshot.data().isTuning === true || owner.snapshot.data().serviceType === serviceType) &&
        owner.snapshot.data().pianoId === pianoId;

      if (active) {
        activeByType.set(serviceType, { ref: owner.ref, data: owner.snapshot.data() });
      } else if (lockSnapshot.exists()) {
        // A lock with no matching open request is stale; the new request overwrites it below.
      }
    });

    serviceTypes.forEach((serviceType, index) => {
      const existing = activeByType.get(serviceType);
      if (existing) {
        // Keep one active request and record this submission as an update to it.
        const updateRef = doc(collection(db, 'serviceRequests', existing.ref.id, 'updates'));
        transaction.set(updateRef, {
          dueDate: dueDate || '',
          note: notes?.trim() || 'Additional request submitted.',
          submitterName: submitterName?.trim() || '',
          submitterEmail: submitterEmail?.trim() || '',
          createdAt: serverTimestamp(),
        });
        createdOrUpdated.set(serviceType, {
          id: existing.ref.id,
          pianoId,
          serviceType,
          status: 'open',
          mergedIntoExisting: true,
        });
        return;
      }

      const ticketRef = ticketRefs[index];
      transaction.set(ticketRef, {
        pianoId,
        serviceType,
        isTuning: isTuningService({ serviceType }, serviceTypeSettings),
        serviceCategory: serviceTypeSettings.find((item) => item.name === serviceType)?.category || 'Other',
        otherServiceType: '',
        dueDate,
        priority: Number(priority),
        notes,
        submitterName: submitterName?.trim() || '',
        submitterEmail: submitterEmail?.trim() || '',
        requestConfirmationEmail,
        status: 'open',
        createdAt: serverTimestamp(),
      });

      if (tuningServiceTypes.includes(serviceType)) {
        const lockRef = doc(db, 'activeServiceRequests', `${pianoId}__${serviceType}`);
        transaction.set(lockRef, {
          requestId: ticketRef.id,
          pianoId,
          serviceType,
          createdAt: serverTimestamp(),
        });
      }

      createdOrUpdated.set(serviceType, {
        id: ticketRef.id,
        pianoId,
        serviceType,
        status: 'open',
        mergedIntoExisting: false,
      });
    });
  });

  return serviceTypes.map((serviceType) => createdOrUpdated.get(serviceType));
}

export async function clearTicket(ticket, entry, serviceTypeSettings = []) {
  const ticketRef = doc(db, 'serviceRequests', ticket.id);
  const entryRef = entry
    ? doc(collection(db, 'serviceRequests', ticket.id, 'timeEntries'))
    : null;
  const isTuning = isTuningService(ticket, serviceTypeSettings);
  const lockRef = isTuning
    ? doc(db, 'activeServiceRequests', `${ticket.pianoId}__${ticket.serviceType}`)
    : null;

  await runTransaction(db, async (transaction) => {
    const lockSnapshot = lockRef ? await transaction.get(lockRef) : null;

    if (entry) {
      transaction.set(entryRef, {
        hours: entry.hours,
        technicianId: entry.technicianId,
        workedAt: entry.workedAt,
        serviceNotes: entry.serviceNotes,
        loggedAt: serverTimestamp(),
      });
    }

    transaction.update(ticketRef, {
      status: 'cleared',
      clearedAt: serverTimestamp(),
    });

    // Only remove this request's lock; never release another active request's lock.
    if (lockSnapshot?.exists() && lockSnapshot.data().requestId === ticket.id) {
      transaction.delete(lockRef);
    }
  });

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

export async function markTicketTimeEntriesGazelleSynced(ticketId, entries) {
  const pending = (entries || []).filter((entry) => entry?.id && !entry.gazelleHistorySyncedAt);
  // Firestore batches are capped at 500 writes; chunk below that limit.
  for (let offset = 0; offset < pending.length; offset += 450) {
    const batch = writeBatch(db);
    pending.slice(offset, offset + 450).forEach((entry) => {
      batch.update(doc(db, 'serviceRequests', ticketId, 'timeEntries', entry.id), {
        gazelleHistorySyncedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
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

export async function reopenTicket(ticket, serviceTypeSettings = []) {
  await runTransaction(db, async (transaction) => {
    const isTuning = isTuningService(ticket, serviceTypeSettings);
    const lockRef = isTuning
      ? doc(db, 'activeServiceRequests', `${ticket.pianoId}__${ticket.serviceType}`)
      : null;
    const lockSnapshot = lockRef ? await transaction.get(lockRef) : null;
    const lockOwnerId = lockSnapshot?.exists() ? lockSnapshot.data().requestId : null;
    const lockOwnerRef = lockOwnerId && lockOwnerId !== ticket.id
      ? doc(db, 'serviceRequests', lockOwnerId)
      : null;
    const lockOwnerSnapshot = lockOwnerRef ? await transaction.get(lockOwnerRef) : null;

    if (lockOwnerId && lockOwnerId !== ticket.id &&
        lockOwnerSnapshot?.exists() && lockOwnerSnapshot.data().status === 'open') {
      throw new Error('Another active tuning request already exists for this piano.');
    }

    // Repair a stale lock left by an older close operation, or reuse this ticket's lock.
    if (isTuning) {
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

export async function updateTicket(ticket, updates, serviceTypeSettings = []) {
  const nextPianoId = updates.pianoId ?? ticket.pianoId;
  const nextServiceType = updates.serviceType ?? ticket.serviceType;

  await runTransaction(db, async (transaction) => {
    const oldIsTuning = ticket.status === 'open' && isTuningService(ticket, serviceTypeSettings);
    const newTicket = {
      ...ticket,
      ...updates,
      serviceType: nextServiceType,
      // When the service type changes, derive tuning behavior from its new
      // configuration instead of carrying the old type's stored flag forward.
      isTuning: updates.isTuning !== undefined
        ? updates.isTuning
        : nextServiceType !== ticket.serviceType
          ? undefined
          : ticket.isTuning,
    };
    const newIsTuning = ticket.status === 'open' && isTuningService(newTicket, serviceTypeSettings);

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

export async function deleteTicket(ticket, serviceTypeSettings = []) {
  const requestRef = doc(db, 'serviceRequests', ticket.id);
  const [timeSnapshot, updateSnapshot] = await Promise.all([
    getDocs(collection(db, 'serviceRequests', ticket.id, 'timeEntries')),
    getDocs(collection(db, 'serviceRequests', ticket.id, 'updates')),
  ]);
  const childRefs = [...timeSnapshot.docs, ...updateSnapshot.docs].map((item) => item.ref);

  // Delete child history in bounded batches to reduce network round trips.
  // Firestore batches support at most 500 writes; leave room for safety.
  for (let offset = 0; offset < childRefs.length; offset += 450) {
    const batch = writeBatch(db);
    childRefs.slice(offset, offset + 450).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }

  const finalBatch = writeBatch(db);
  finalBatch.delete(requestRef);
  if (ticket.status === 'open' && isTuningService(ticket, serviceTypeSettings)) {
    finalBatch.delete(doc(
      db,
      'activeServiceRequests',
      `${ticket.pianoId}__${ticket.serviceType}`
    ));
  }
  await finalBatch.commit();
}


export async function updateTicketUpdate(ticketId, updateId, updates) {
  await updateDoc(doc(db, 'serviceRequests', ticketId, 'updates', updateId), updates);
}

export async function deleteTicketUpdate(ticketId, updateId) {
  await deleteDoc(doc(db, 'serviceRequests', ticketId, 'updates', updateId));
}
