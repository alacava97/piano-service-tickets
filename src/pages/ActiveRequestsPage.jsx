import { useEffect, useMemo, useState } from 'react';
import RequestFilters from '../components/RequestFilters';
import RequestGroup from '../components/RequestGroup';
import {
  clearTicket,
  deleteTicket,
  getTickets,
  logTicketTime,
  markTicketTimeEntriesGazelleSynced,
  reopenTicket,
  updateTicket,
} from '../services/tickets';
import { getActiveTechnicians } from '../services/technicians';
import { notifyServiceRequestActivity, syncGazelleServiceHistory } from '../services/messaging';
import { getServiceRequestSettings } from '../services/settings';
import { defaultServiceTypeSettings } from '../constants/serviceTypes';

export default function ActiveRequestsPage() {
  const [tickets, setTickets] = useState([]);
  const [filters, setFilters] = useState({ location: '', make: '', model: '', team: '', serviceType: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clearingId, setClearingId] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [loggingId, setLoggingId] = useState('');
  const [technicians, setTechnicians] = useState([]);
  const [viewMode, setViewMode] = useState('dueDate');
  const [defaultDueDays, setDefaultDueDays] = useState(14);
  const [serviceTypeSettings, setServiceTypeSettings] = useState(defaultServiceTypeSettings);

  useEffect(() => {
    getServiceRequestSettings()
      .then((settings) => {
        const days = Number(settings.defaultDueDays);
        if (Number.isInteger(days) && days >= 0) setDefaultDueDays(days);
        const configuredTypes = Array.isArray(settings.serviceTypes) && settings.serviceTypes.length
          ? settings.serviceTypes
          : defaultServiceTypeSettings;
        setServiceTypeSettings(configuredTypes.map((item) => ({
          ...item,
          category: ['Tech', 'Case', 'Other'].includes(item.category) ? item.category : 'Other',
          isTuning: item.isTuning === true,
        })));
      })
      .catch(() => {
        // Keep the established 14-day default when settings are unavailable.
      });
  }, []);

  useEffect(() => {
    Promise.all([getTickets(), getActiveTechnicians()])
      .then(([loadedTickets, loadedTechnicians]) => {
        setTickets(loadedTickets);
        setTechnicians(loadedTechnicians);
      })
      .catch((requestError) => {
        setError(requestError.message || 'Unable to load service requests.');
      })
      .finally(() => setLoading(false));
  }, []);

  async function clearRequest(ticketId, entry) {
    setError('');
    setClearingId(ticketId);

    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');

      const timeEntry = await clearTicket(ticket, entry);

      const allWorkLog = [...(ticket.timeEntries || []), ...(timeEntry ? [timeEntry] : [])];
      const unsyncedWorkLog = allWorkLog.filter((item) => !item.gazelleHistorySyncedAt);
      const issues = [];
      const workLog = allWorkLog.map((item) => ({
        ...item,
        technicianName: technicians.find((technician) => technician.id === item.technicianId)?.name || item.technicianName || item.technicianId || '',
      }));
      setTickets((current) => current.map((item) =>
        item.id === ticketId
          ? {
              ...item,
              status: 'cleared',
              clearedAt: { toDate: () => new Date() },
              timeEntries: allWorkLog,
            }
          : item
      ));

      if (unsyncedWorkLog.length) {
        try {
          const isTuning = ticket.isTuning === true || serviceTypeSettings.find((item) => item.name === ticket.serviceType)?.isTuning === true || ticket.serviceType === 'Tuning';
          const gazelleResult = await syncGazelleServiceHistory(ticket, ticket.piano, unsyncedWorkLog.map((item) => ({
            ...item,
            technicianName: technicians.find((technician) => technician.id === item.technicianId)?.name || item.technicianName || item.technicianId || '',
          })), isTuning);
          if (!gazelleResult?.skipped) {
            await markTicketTimeEntriesGazelleSynced(ticket.id, unsyncedWorkLog);
            const syncedIds = new Set(unsyncedWorkLog.map((item) => item.id));
            setTickets((current) => current.map((item) => item.id === ticket.id
              ? { ...item, timeEntries: (item.timeEntries || []).map((entry) => syncedIds.has(entry.id) ? { ...entry, gazelleHistorySyncedAt: new Date() } : entry) }
              : item));
          } else if (ticket.piano?.source === 'gazelle' || String(ticket.pianoId || '').startsWith('gazelle__') || !ticket.piano) {
            issues.push('Gazelle service history was skipped: ' + (gazelleResult.reason || 'The piano could not be matched to Gazelle.'));
          }
        } catch (gazelleError) {
          issues.push('Gazelle service history could not be updated: ' + (gazelleError?.message || 'Unknown Gazelle error.'));
        }
      }

      const clearedTicket = { ...ticket, status: 'cleared', clearedAt: new Date(), timeEntries: workLog };
      const notificationResult = await notifyServiceRequestActivity('cleared', clearedTicket, technicians);
      if (!notificationResult?.sent) {
        issues.push('Email notification was not sent: ' + (notificationResult?.reason || 'The email service did not confirm delivery.'));
      }
      if (issues.length) setError('Request was cleared. ' + issues.join(' '));
      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to clear the service request.');
      return false;
    } finally {
      setClearingId('');
    }
  }

  async function logTime(ticketId, entry) {
    setError('');
    setLoggingId(ticketId);

    try {
      const timeEntry = await logTicketTime(ticketId, entry);
      const ticket = tickets.find((item) => item.id === ticketId);

      setTickets((current) => current.map((item) =>
        item.id === ticketId
          ? { ...item, timeEntries: [...(item.timeEntries || []), timeEntry] }
          : item
      ));

      if (ticket) {
        try {
          const isTuning = ticket.isTuning === true || serviceTypeSettings.find((item) => item.name === ticket.serviceType)?.isTuning === true || ticket.serviceType === 'Tuning';
          const gazelleResult = await syncGazelleServiceHistory(ticket, ticket.piano, [{
            ...timeEntry,
            technicianName: technicians.find((technician) => technician.id === timeEntry.technicianId)?.name || timeEntry.technicianId || '',
          }], isTuning);
          if (!gazelleResult?.skipped) {
            await markTicketTimeEntriesGazelleSynced(ticket.id, [timeEntry]);
            setTickets((current) => current.map((item) => item.id === ticket.id
              ? { ...item, timeEntries: (item.timeEntries || []).map((entry) => entry.id === timeEntry.id ? { ...entry, gazelleHistorySyncedAt: new Date() } : entry) }
              : item));
          } else if (String(ticket.pianoId || '').startsWith('gazelle__')) {
            setError('Hours were logged, but Gazelle service history was skipped: ' + (gazelleResult.reason || 'Unknown reason.'));
          }
        } catch (gazelleError) {
          setError('Hours were logged, but Gazelle service history could not be updated: ' + (gazelleError?.message || 'Unknown Gazelle error.'));
        }
      }

      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to log the service time.');
      return false;
    } finally {
      setLoggingId('');
    }
  }

  async function reopenRequest(ticketId) {
    setError('');
    setUpdatingId(ticketId);

    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');

      await reopenTicket(ticket);

      setTickets((current) => current.map((item) =>
        item.id === ticketId ? { ...item, status: 'open', clearedAt: null } : item
      ));

      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to reopen the service request.');
      return false;
    } finally {
      setUpdatingId('');
    }
  }

  async function updateRequest(ticketId, updates) {
    setError('');
    setUpdatingId(ticketId);

    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');

      await updateTicket(ticket, updates);

      setTickets((current) => current.map((item) =>
        item.id === ticketId
          ? {
              ...item,
              ...updates,
              piano: updates.pianoId && updates.pianoId !== item.pianoId
                ? null
                : item.piano,
            }
          : item
      ));

      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to update the service request.');
      return false;
    } finally {
      setUpdatingId('');
    }
  }

  async function deleteRequest(ticketId) {
    setError('');
    setDeletingId(ticketId);

    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');

      await deleteTicket(ticket);
      setTickets((current) => current.filter((item) => item.id !== ticketId));
    } catch (requestError) {
      setError(requestError.message || 'Unable to delete the service request.');
    } finally {
      setDeletingId('');
    }
  }

  const displayTickets = useMemo(() => tickets.map((ticket) => {
    if (ticket.dueDate) return ticket;

    const submittedAt = typeof ticket.createdAt?.toDate === 'function'
      ? ticket.createdAt.toDate()
      : ticket.createdAt instanceof Date
        ? ticket.createdAt
        : ticket.createdAt
          ? new Date(ticket.createdAt)
          : null;

    if (!submittedAt || Number.isNaN(submittedAt.getTime())) return ticket;

    const dueDate = new Date(submittedAt);
    dueDate.setDate(dueDate.getDate() + defaultDueDays);
    const effectiveDueDate = [
      dueDate.getFullYear(),
      String(dueDate.getMonth() + 1).padStart(2, '0'),
      String(dueDate.getDate()).padStart(2, '0'),
    ].join('-');

    return { ...ticket, effectiveDueDate };
  }), [tickets, defaultDueDays]);

  const pianos = useMemo(() => {
    const unique = new Map();
    tickets.forEach((ticket) => {
      if (ticket.piano) unique.set(ticket.piano.id, ticket.piano);
    });
    return Array.from(unique.values());
  }, [tickets]);

  const matchesFilters = (ticket) => {
    const piano = ticket.piano;
    if (!piano) return false;
    if (filters.location && piano.location !== filters.location) return false;
    if (filters.make && piano.make !== filters.make) return false;
    if (filters.model && piano.model !== filters.model) return false;

    if (filters.team) {
      const team = String(serviceTypeSettings.find((item) => item.name === ticket.serviceType)?.category || 'Other').toLowerCase();
      if (team !== filters.team) return false;
    }
    if (filters.serviceType && ticket.serviceType !== filters.serviceType) return false;

    return true;
  };

  const activeTickets = useMemo(
    () => displayTickets.filter((ticket) => ticket.status === 'open' && matchesFilters(ticket)),
    [displayTickets, filters, serviceTypeSettings]
  );

  const clearedTickets = useMemo(
    () => displayTickets.filter((ticket) => ticket.status === 'cleared' && matchesFilters(ticket)),
    [displayTickets, filters, serviceTypeSettings]
  );

  return (
    <main className="app">
      <header className="page-header">
        <h1>Service Requests</h1>
        <p>
          {activeTickets.length} active request{activeTickets.length === 1 ? '' : 's'}
          {' · '}
          {clearedTickets.length} cleared
        </p>
      </header>

      {!loading && !error && (
        <RequestFilters pianos={pianos} tickets={tickets} onChange={setFilters} viewMode={viewMode} onViewModeChange={setViewMode} />
      )}
      {loading && <p>Loading service requests...</p>}
      {error && <p className="error">{error}</p>}

      {!loading && !error && !activeTickets.length && !clearedTickets.length && (
        <p>No service requests match the selected filters.</p>
      )}

      {!loading && !error && viewMode === 'dueDate' && activeTickets.length > 0 && (
        <section className="request-history-group request-history-group--active">
          <header className="request-history-group-header">
            <div>
              <h2>Active requests</h2>
              <p>Open work, sorted by due date</p>
            </div>
            <span className="request-history-group-count">{activeTickets.length}</span>
          </header>
          <div className="request-history-group-list">
            <RequestGroup
              pianos={pianos}
              tickets={[...activeTickets].sort((a, b) => {
                const dueA = (a.effectiveDueDate || a.dueDate) ? new Date(a.effectiveDueDate || a.dueDate).getTime() : Number.NEGATIVE_INFINITY;
                const dueB = (b.effectiveDueDate || b.dueDate) ? new Date(b.effectiveDueDate || b.dueDate).getTime() : Number.NEGATIVE_INFINITY;
                const validA = Number.isFinite(dueA) ? dueA : Number.NEGATIVE_INFINITY;
                const validB = Number.isFinite(dueB) ? dueB : Number.NEGATIVE_INFINITY;
                if (validA !== validB) return validA - validB;

                const serialA = String(a.piano?.serialNumber ?? a.piano?.serial ?? '').trim();
                const serialB = String(b.piano?.serialNumber ?? b.piano?.serial ?? '').trim();
                return serialA.localeCompare(serialB, undefined, { numeric: true, sensitivity: 'base' });
              })}
              active
              groupByPiano={false}
              collapseRequests
              onClear={clearRequest}
              clearingId={clearingId}
              onUpdate={updateRequest}
              updatingId={updatingId}
              onDelete={deleteRequest}
              deletingId={deletingId}
              technicians={technicians}
              serviceTypeSettings={serviceTypeSettings}
              onLogTime={logTime}
              loggingId={loggingId}
              onReopen={reopenRequest}
            />
          </div>
        </section>
      )}

      {!loading && !error && viewMode === 'dueDate' && clearedTickets.length > 0 && (
        <section className="request-history-group request-history-group--completed">
          <header className="request-history-group-header">
            <div>
              <h2>Completed requests</h2>
              <p>Completed work, sorted by due date</p>
            </div>
            <span className="request-history-group-count">{clearedTickets.length}</span>
          </header>
          <div className="request-history-group-list">
            <RequestGroup
              pianos={pianos}
              tickets={[...clearedTickets].sort((a, b) => {
                const dueA = a.dueDate ? new Date(a.dueDate).getTime() : Number.NEGATIVE_INFINITY;
                const dueB = b.dueDate ? new Date(b.dueDate).getTime() : Number.NEGATIVE_INFINITY;
                const validA = Number.isFinite(dueA) ? dueA : Number.NEGATIVE_INFINITY;
                const validB = Number.isFinite(dueB) ? dueB : Number.NEGATIVE_INFINITY;
                if (validA !== validB) return validB - validA;

                const serialA = String(a.piano?.serialNumber ?? a.piano?.serial ?? '').trim();
                const serialB = String(b.piano?.serialNumber ?? b.piano?.serial ?? '').trim();
                return serialA.localeCompare(serialB, undefined, { numeric: true, sensitivity: 'base' });
              })}
              active={false}
              groupByPiano={false}
              collapseRequests
              onClear={clearRequest}
              clearingId={clearingId}
              onUpdate={updateRequest}
              updatingId={updatingId}
              onDelete={deleteRequest}
              deletingId={deletingId}
              technicians={technicians}
              serviceTypeSettings={serviceTypeSettings}
              onLogTime={logTime}
              loggingId={loggingId}
              onReopen={reopenRequest}
            />
          </div>
        </section>
      )}

      {!loading && !error && viewMode === 'piano' && activeTickets.length > 0 && (
        <section className="request-history-group request-history-group--active">
          <header className="request-history-group-header">
            <div>
              <h2>Active requests</h2>
              <p>Work that still needs attention</p>
            </div>
            <span className="request-history-group-count">{activeTickets.length}</span>
          </header>
          <div className="request-history-group-list">
            <RequestGroup
              pianos={pianos}
              tickets={activeTickets}
              active
              onClear={clearRequest}
              clearingId={clearingId}
              onUpdate={updateRequest}
              updatingId={updatingId}
              onDelete={deleteRequest}
              deletingId={deletingId}
              technicians={technicians}
              serviceTypeSettings={serviceTypeSettings}
              onLogTime={logTime}
              loggingId={loggingId}
              onReopen={reopenRequest}
            />
          </div>
        </section>
      )}

      {!loading && !error && viewMode === 'piano' && clearedTickets.length > 0 && (
        <section className="request-history-group request-history-group--completed">
          <header className="request-history-group-header">
            <div>
              <h2>Completed &amp; closed requests</h2>
              <p>Previously serviced or closed requests</p>
            </div>
            <span className="request-history-group-count">{clearedTickets.length}</span>
          </header>
          <div className="request-history-group-list">
            <RequestGroup
              pianos={pianos}
              tickets={clearedTickets}
              active={false}
              onClear={clearRequest}
              clearingId={clearingId}
              onUpdate={updateRequest}
              updatingId={updatingId}
              onDelete={deleteRequest}
              deletingId={deletingId}
              technicians={technicians}
              serviceTypeSettings={serviceTypeSettings}
              onLogTime={logTime}
              loggingId={loggingId}
              onReopen={reopenRequest}
            />
          </div>
        </section>
      )}
    </main>
  );
}
