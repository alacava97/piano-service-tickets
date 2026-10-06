import { useEffect, useMemo, useState } from 'react';
import RequestFilters from '../components/RequestFilters';
import RequestGroup from '../components/RequestGroup';
import {
  clearTicket,
  deleteTicket,
  getTickets,
  logTicketTime,
  reopenTicket,
  updateTicket,
} from '../services/tickets';

export default function ActiveRequestsPage() {
  const [tickets, setTickets] = useState([]);
  const [filters, setFilters] = useState({ location: '', make: '', model: '', serviceCategory: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clearingId, setClearingId] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [loggingId, setLoggingId] = useState('');
  const [technicians, setTechnicians] = useState([]);

  useEffect(() => {
    Promise.all([getTickets(), import('../services/technicians').then(({ getActiveTechnicians }) => getActiveTechnicians())])
      .then(([loadedTickets, loadedTechnicians]) => {
        setTickets(loadedTickets);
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
      const ticket = tickets.find((item) => item.id === requestId);
      if (!ticket) throw new Error('Service request not found.');

      const timeEntry = await clearTicket(ticket, entry);

      setTickets((current) => current.map((item) =>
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
      const timeEntry = await logTicketTime(requestId, entry);

      setTickets((current) => current.map((request) =>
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

      await reopenTicket(ticket);

      setTickets((current) => current.map((item) =>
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

      await updateTicket(ticket, updates);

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

      await deleteTicket(ticket);
      setTickets((current) => current.filter((item) => item.id !== requestId));
    } catch (requestError) {
      setError(requestError.message || 'Unable to delete the service request.');
    } finally {
      setDeletingId('');
    }
  }

  const matchesFilters = (ticket) => {
    const piano = ticket.piano;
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
      const category = techServices.has(ticket.serviceType)
        ? 'tech'
        : caseServices.has(request.serviceType)
          ? 'case'
          : 'other';

      if (category !== filters.serviceCategory) return false;
    }

    return true;
  };

  const activeRequests = useMemo(
    () => tickets.filter((ticket) => ticket.status === 'open' && matchesFilters(ticket)),
    [tickets, filters]
  );

  const clearedRequests = useMemo(
    () => tickets.filter((ticket) => ticket.status === 'cleared' && matchesFilters(ticket)),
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

      {!loading && !error && <RequestFilters pianos={tickets.map((ticket) => ticket.piano).filter(Boolean)} onChange={setFilters} />}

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
            tickets={activeRequests}
            pianos={tickets.map((ticket) => ticket.piano).filter(Boolean)}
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
            tickets={clearedRequests}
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
