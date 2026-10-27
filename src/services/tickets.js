import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  documentId,
  getDocs,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  where,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isTuningService } from '../constants/serviceTypes';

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

export function subscribeTickets(onChange, onError = () => {}, selectedPianoId = '') {
  let ticketData = new Map();
  let pianoData = new Map();
  const childUnsubscribes = new Map();
  const childData = new Map();
  let stopped = false;

  const emit = () => {
    if (stopped) return;
    onChange([...ticketData.entries()].map(([id, ticket]) => ({
      ...ticket,
      piano: pianoData.get(ticket.pianoId) || null,
      timeEntries: childData.get(id)?.timeEntries || [],
      updates: childData.get(id)?.updates || [],
    })));
  };

  const stopChildren = (id) => {
    const unsubscribes = childUnsubscribes.get(id) || [];
    unsubscribes.forEach((unsubscribe) => unsubscribe());
    childUnsubscribes.delete(id);
    childData.delete(id);
  };

  const selectedIds = new Set((Array.isArray(selectedPianoId) ? selectedPianoId : [selectedPianoId]).filter(Boolean));

  const unsubPianos = onSnapshot(collection(db, 'pianos'), (snapshot) => {
    pianoData = new Map(snapshot.docs.map((item) => [item.id, { id: item.id, ...item.data() }]));
    emit();
  }, onError);

  const unsubRequests = onSnapshot(collection(db, 'serviceRequests'), (snapshot) => {
    const ticketDocs = snapshot.docs;
    const neededIds = new Set(ticketDocs
      .filter((item) => selectedIds.has(item.data().pianoId))
      .map((item) => item.id));

    childUnsubscribes.forEach((_, id) => {
      if (!neededIds.has(id)) stopChildren(id);
    });

    ticketData = new Map(ticketDocs.map((item) => [item.id, { id: item.id, ...item.data() }]));

    // History subcollections are the expensive part of this listener. Only
    // subscribe to them for the piano currently being viewed, not every request
    // in the database.
    ticketDocs.forEach((item) => {
      const id = item.id;
      if (!neededIds.has(id) || childUnsubscribes.has(id)) return;

      childData.set(id, { timeEntries: [], updates: [] });
      const unsubTime = onSnapshot(collection(db, 'serviceRequests', id, 'timeEntries'), (entries) => {
        childData.set(id, {
          ...(childData.get(id) || {}),
          timeEntries: entries.docs.map((entry) => ({ id: entry.id, ...entry.data() })),
        });
        emit();
      }, onError);
      const unsubUpdates = onSnapshot(collection(db, 'serviceRequests', id, 'updates'), (updates) => {
        childData.set(id, {
          ...(childData.get(id) || {}),
          updates: updates.docs.map((update) => ({ id: update.id, ...update.data() })),
        });
        emit();
      }, onError);
      childUnsubscribes.set(id, [unsubTime, unsubUpdates]);
    });

    emit();
  }, onError);

  return () => {
    stopped = true;
    unsubPianos();
    unsubRequests();
    childUnsubscribes.forEach((unsubscribes) => unsubscribes.forEach((unsubscribe) => unsubscribe()));
    childUnsubscribes.clear();
  };
}

export async function getTickets() {
  const [pianoSnapshot, ticketSnapshot] = await Promise.all([
    getDocs(collection(db, 'pianos')),
    getDocs(collection(db, 'serviceRequests')),
  ]);

  const pianos = new Map(mapSnapshot(pianoSnapshot).map((piano) => [piano.id, piano]));
  const ticketRecords = mapSnapshot(ticketSnapshot);
  const missingPianoTickets = ticketRecords.filter((ticket) => ticket.pianoId && !pianos.has(ticket.pianoId));
  const gazelleIds = [...new Set(missingPianoTickets.map((ticket) =>
    String(ticket.pianoId).startsWith('gazelle__')
      ? String(ticket.pianoId).slice('gazelle__'.length)
      : String(ticket.pianoId)
  ).filter(Boolean))];
  // Firestore document lookups inside a loop create one network request per
  // piano ID. Fetch cache documents in bounded document-ID queries instead.
  const gazelleSnapshots = [];
  for (let offset = 0; offset < gazelleIds.length; offset += 30) {
    const ids = gazelleIds.slice(offset, offset + 30);
    try {
      const snapshot = await getDocs(query(
        collection(db, 'gazellePianosCache'),
        where(documentId(), 'in', ids)
      ));
      const found = new Map(snapshot.docs.map((item) => [item.id, item.data()]));
      ids.forEach((id) => gazelleSnapshots.push([id, found.get(id) || null]));
    } catch {
      // A cache lookup must not prevent the rest of the request list from loading.
      ids.forEach((id) => gazelleSnapshots.push([id, null]));
    }
  }
  const gazelleCache = new Map(gazelleSnapshots);
  const hasCachedGazellePianos = gazelleSnapshots.some(([, data]) => Boolean(data));
  const locations = hasCachedGazellePianos
    ? mapSnapshot(await getDocs(collection(db, 'locations')))
    : [];
  const gazellePianos = new Map();

  missingPianoTickets.forEach((ticket) => {
    const gazelleId = String(ticket.pianoId).startsWith('gazelle__')
      ? String(ticket.pianoId).slice('gazelle__'.length)
      : String(ticket.pianoId);
    const cached = gazelleCache.get(gazelleId);
    if (cached) {
      gazellePianos.set(ticket.pianoId, normalizeCachedGazellePiano(ticket.pianoId, gazelleId, cached, locations));
    }
  });

  // Collection-group queries replace two subcollection requests per ticket
  // with two queries for the whole history. This reduces API request volume as
  // the request count grows, while preserving all history in the result.
  let timeDocs = [];
  let updateDocs = [];
  try {
    const [timeSnapshot, updateSnapshot] = await Promise.all([
      getDocs(collectionGroup(db, 'timeEntries')),
      getDocs(collectionGroup(db, 'updates')),
    ]);
    timeDocs = timeSnapshot.docs;
    updateDocs = updateSnapshot.docs;
  } catch (historyQueryError) {
    // Some deployed Firestore rulesets allow direct subcollection reads but not
    // collection-group queries. Preserve compatibility with those rulesets.
    const histories = await Promise.all(ticketRecords.map(async (ticket) => {
      const [timeSnapshot, updateSnapshot] = await Promise.all([
        getDocs(collection(db, 'serviceRequests', ticket.id, 'timeEntries')),
        getDocs(collection(db, 'serviceRequests', ticket.id, 'updates')),
      ]);
      return { ticketId: ticket.id, timeDocs: timeSnapshot.docs, updateDocs: updateSnapshot.docs };
    }));
    histories.forEach((history) => {
      timeDocs.push(...history.timeDocs);
      updateDocs.push(...history.updateDocs);
    });
  }
  const timeEntriesByRequest = new Map();
  const updatesByRequest = new Map();

  timeDocs.forEach((item) => {
    const requestId = item.ref.parent.parent?.id;
    if (!requestId) return;
    if (!timeEntriesByRequest.has(requestId)) timeEntriesByRequest.set(requestId, []);
    timeEntriesByRequest.get(requestId).push({ id: item.id, ...item.data() });
  });
  updateDocs.forEach((item) => {
    const requestId = item.ref.parent.parent?.id;
    if (!requestId) return;
    if (!updatesByRequest.has(requestId)) updatesByRequest.set(requestId, []);
    updatesByRequest.get(requestId).push({ id: item.id, ...item.data() });
  });

  return ticketRecords.map((ticket) => ({
    ...ticket,
    piano: pianos.get(ticket.pianoId) || gazellePianos.get(ticket.pianoId) || null,
    timeEntries: timeEntriesByRequest.get(ticket.id) || [],
    updates: updatesByRequest.get(ticket.id) || [],
  }));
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
  await Promise.all(pending.map((entry) => updateDoc(
    doc(db, 'serviceRequests', ticketId, 'timeEntries', entry.id),
    { gazelleHistorySyncedAt: serverTimestamp() }
  )));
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
  const timeSnapshot = await getDocs(
    collection(db, 'serviceRequests', ticket.id, 'timeEntries')
  );

  await Promise.all(timeSnapshot.docs.map((item) => deleteDoc(item.ref)));
  await deleteDoc(doc(db, 'serviceRequests', ticket.id));

  if (ticket.status === 'open' && isTuningService(ticket, serviceTypeSettings)) {
    await deleteDoc(
      doc(
        db,
        'activeServiceRequests',
        `${ticket.pianoId}__${ticket.serviceType}`
      )
    );
  }
}


export async function updateTicketUpdate(ticketId, updateId, updates) {
  await updateDoc(doc(db, 'serviceRequests', ticketId, 'updates', updateId), updates);
}

export async function deleteTicketUpdate(ticketId, updateId) {
  await deleteDoc(doc(db, 'serviceRequests', ticketId, 'updates', updateId));
}
