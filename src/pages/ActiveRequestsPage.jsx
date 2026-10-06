import { useEffect, useMemo, useState } from 'react';
import RequestFilters from '../components/RequestFilters';
import RequestGroup from '../components/RequestGroup';
import {
  clearServiceRequest,
  deleteServiceRequest,
  getServiceRequestsWithDetails,
  logServiceTime,
  reopenServiceRequest,
  updateServiceRequest,
} from '../services/serviceRequests';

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
    getServiceRequestsWithDetails()
      .then(({ pianos: loadedPianos, requests: loadedRequests, technicians: loadedTechnicians }) => {
        setPianos(loadedPianos);
        setRequests(loadedRequests);
        setTechnicians(loadedTechnicians);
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
      const request = requests.find((item) => item.id === requestId);
      if (!request) throw new Error('Service request not found.');

      const timeEntry = await clearServiceRequest(request, entry);

      setRequests((current) => current.map((item) =>
        item.id === requestId
          ? {
              ...item,
              status: 'cleared',
              clearedAt: { toDate: () => new Date() },
              timeEntries: [...(item.timeEntries || []), timeEntry],
            }
          : item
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
      const timeEntry = await logServiceTime(requestId, entry);

      setRequests((current) => current.map((request) =>
        request.id === requestId
          ? { ...request, timeEntries: [...(request.timeEntries || []), timeEntry] }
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
      const request = requests.find((item) => item.id === requestId);
      if (!request) throw new Error('Service request not found.');

      await reopenServiceRequest(request);

      setRequests((current) => current.map((item) =>
        item.id === requestId ? { ...item, status: 'open', clearedAt: null } : item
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
      const request = requests.find((item) => item.id === requestId);
      if (!request) throw new Error('Service request not found.');

      await updateServiceRequest(request, updates);

      setRequests((current) => current.map((item) =>
        item.id === requestId ? { ...item, ...updates } : item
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
      const request = requests.find((item) => item.id === requestId);
      if (!request) throw new Error('Service request not found.');

      await deleteServiceRequest(request);
      setRequests((current) => current.filter((item) => item.id !== requestId));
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
