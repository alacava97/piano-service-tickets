import { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import RequestFilters from '../components/RequestFilters';
import RequestGroup from '../components/RequestGroup';

export default function ActiveRequestsPage() {
  const [pianos, setPianos] = useState([]);
  const [requests, setRequests] = useState([]);
  const [filters, setFilters] = useState({ location: '', make: '', model: '', serviceCategory: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clearingId, setClearingId] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [loggingId, setLoggingId] = useState('');
  const [technicians, setTechnicians] = useState([]);

  useEffect(() => {
    Promise.all([
      getDocs(collection(db, 'pianos')),
      getDocs(collection(db, 'serviceRequests')),
      getDocs(collection(db, 'technicians')),
    ])
      .then(([pianoSnapshot, requestSnapshot, technicianSnapshot]) => {
        setPianos(pianoSnapshot.docs.map((item) => ({ id: item.id, ...item.data() })));

        const loadedRequests = requestSnapshot.docs.map((item) => ({
          id: item.id,
          ...item.data(),
        }));

        return Promise.all(
          loadedRequests.map(async (request) => {
            const timeSnapshot = await getDocs(
              collection(db, 'serviceRequests', request.id, 'timeEntries')
            );

            return {
              ...request,
              timeEntries: timeSnapshot.docs.map((item) => ({
                id: item.id,
                ...item.data(),
              })),
            };
          })
        ).then((requestsWithTime) => {
          setRequests(requestsWithTime);
        }).then(() => {
          setTechnicians(
            technicianSnapshot.docs
              .map((item) => ({ id: item.id, ...item.data() }))
              .filter((technician) => technician.active !== false)
              .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
          );
        });
      })
      .catch((requestError) => {
        setError(requestError.message || 'Unable to load service requests.');
      })
      .finally(() => setLoading(false));
  }, []);

  async function clearRequest(requestId, entry) {
    setError('');
    setClearingId(requestId);

    try {
      const batch = writeBatch(db);
      const requestRef = doc(db, 'serviceRequests', requestId);
      const entryRef = doc(collection(db, 'serviceRequests', requestId, 'timeEntries'));

      batch.set(entryRef, {
        hours: entry.hours,
        technicianId: entry.technicianId,
        workedAt: entry.workedAt,
        loggedAt: serverTimestamp(),
      });

      batch.update(requestRef, {
        status: 'cleared',
        clearedAt: serverTimestamp(),
      });

      await batch.commit();

      setRequests((current) => current.map((request) =>
        request.id === requestId
          ? {
              ...request,
              status: 'cleared',
              clearedAt: { toDate: () => new Date() },
              timeEntries: [
                ...(request.timeEntries || []),
                {
                  id: entryRef.id,
                  hours: entry.hours,
                  technicianId: entry.technicianId,
                  workedAt: entry.workedAt,
                },
              ],
            }
          : request
      ));

      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to clear the service request.');
      return false;
    } finally {
      setClearingId('');
    }
  }

  async function logTime(requestId, entry) {
    setError('');
    setLoggingId(requestId);

    try {
      const entryRef = await addDoc(
        collection(db, 'serviceRequests', requestId, 'timeEntries'),
        {
          hours: entry.hours,
          technicianId: entry.technicianId,
          workedAt: entry.workedAt,
          loggedAt: serverTimestamp(),
        }
      );

      setRequests((current) => current.map((request) =>
        request.id === requestId
          ? {
              ...request,
              timeEntries: [
                ...(request.timeEntries || []),
                {
                  id: entryRef.id,
                  hours: entry.hours,
                  technicianId: entry.technicianId,
                  workedAt: entry.workedAt,
                },
              ],
            }
          : request
      ));

      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to log the service time.');
      return false;
    } finally {
      setLoggingId('');
    }
  }

  async function reopenRequest(requestId) {
    setError('');
    setUpdatingId(requestId);

    try {
      await updateDoc(doc(db, 'serviceRequests', requestId), {
        status: 'open',
        clearedAt: null,
      });

      setRequests((current) => current.map((request) =>
        request.id === requestId
          ? { ...request, status: 'open', clearedAt: null }
          : request
      ));

      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to reopen the service request.');
      return false;
    } finally {
      setUpdatingId('');
    }
  }

  async function updateRequest(requestId, updates) {
    setError('');
    setUpdatingId(requestId);

    try {
      await updateDoc(doc(db, 'serviceRequests', requestId), updates);

      setRequests((current) => current.map((request) =>
        request.id === requestId ? { ...request, ...updates } : request
      ));

      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to update the service request.');
      return false;
    } finally {
      setUpdatingId('');
    }
  }

  async function deleteRequest(requestId) {
    setError('');
    setDeletingId(requestId);

    try {
      const timeSnapshot = await getDocs(
        collection(db, 'serviceRequests', requestId, 'timeEntries')
      );

      await Promise.all(timeSnapshot.docs.map((item) => deleteDoc(item.ref)));
      await deleteDoc(doc(db, 'serviceRequests', requestId));

      setRequests((current) => current.filter((request) => request.id !== requestId));
    } catch (requestError) {
      setError(requestError.message || 'Unable to delete the service request.');
    } finally {
      setDeletingId('');
    }
  }

  const pianoById = useMemo(
    () => new Map(pianos.map((piano) => [piano.id, piano])),
    [pianos]
  );

  const matchesFilters = (request) => {
    const piano = pianoById.get(request.pianoId);
    const techServices = new Set([
      'Tuning',
      'Regulation',
      'Voicing',
      'Repair',
      'Sold Piano',
      'C&A Rental',
      'Event Prep',
      'Selection Prep',
    ]);
    const caseServices = new Set(['Case Repair', 'Case Cleaning']);

    if (!piano) return false;
    if (filters.location && piano.location !== filters.location) return false;
    if (filters.make && piano.make !== filters.make) return false;
    if (filters.model && piano.model !== filters.model) return false;

    if (filters.serviceCategory) {
      const category = techServices.has(request.serviceType)
        ? 'tech'
        : caseServices.has(request.serviceType)
          ? 'case'
          : 'other';

      if (category !== filters.serviceCategory) return false;
    }

    return true;
  };

  const activeRequests = useMemo(
    () => requests.filter((request) => request.status === 'open' && matchesFilters(request)),
    [requests, filters, pianoById]
  );

  const clearedRequests = useMemo(
    () => requests.filter((request) => request.status === 'cleared' && matchesFilters(request)),
    [requests, filters, pianoById]
  );

  return (
    <main className="app">
      <header className="page-header">
        <h1>Service Requests</h1>
        <p>
          {activeRequests.length} active request{activeRequests.length === 1 ? '' : 's'}
          {' · '}
          {clearedRequests.length} cleared
        </p>
      </header>

      {!loading && !error && <RequestFilters pianos={pianos} onChange={setFilters} />}

      {loading && <p>Loading service requests...</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !error && !activeRequests.length && !clearedRequests.length && (
        <p>No service requests match the selected filters.</p>
      )}

      {!loading && !error && activeRequests.length > 0 && (
        <section className="request-history-section">
          <div className="request-section-header">
            <h2>Active Requests</h2>
            <p>Open service requests grouped by piano.</p>
          </div>

          <RequestGroup
            requests={activeRequests}
            pianos={pianos}
            active
            onClear={clearRequest}
            clearingId={clearingId}
            onUpdate={updateRequest}
            updatingId={updatingId}
            onDelete={deleteRequest}
            deletingId={deletingId}
            technicians={technicians}
            onLogTime={logTime}
            loggingId={loggingId}
            onReopen={reopenRequest}
          />
        </section>
      )}

      {!loading && !error && clearedRequests.length > 0 && (
        <section className="request-history-section">
          <div className="request-section-header">
            <h2>Request History</h2>
            <p>Previously cleared service requests grouped by piano.</p>
          </div>

          <RequestGroup
            requests={clearedRequests}
            pianos={pianos}
            active={false}
            onClear={clearRequest}
            clearingId={clearingId}
            onUpdate={updateRequest}
            updatingId={updatingId}
            onDelete={deleteRequest}
            deletingId={deletingId}
            technicians={technicians}
            onLogTime={logTime}
            loggingId={loggingId}
            onReopen={reopenRequest}
          />
        </section>
      )}
    </main>
  );
}
