import { useEffect, useMemo, useState } from 'react';
import RequestFilters from '../components/RequestFilters';
import RequestGroup from '../components/RequestGroup';
import {
  clearTicket,
  deleteTicket,
  getOpenTicketsPage,
  getCompletedTicketsPage,
  getTicketHistory,
  logTicketTime,
  reopenTicket,
  updateTicket,
  updateTicketUpdate,
  deleteTicketUpdate,
} from '../services/tickets';
import { getActiveTechnicians } from '../services/technicians';
import { notifyServiceRequestActivity } from '../services/messaging';
import { syncTicketWorkLogs } from '../services/requestActions';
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
  const [openCursor, setOpenCursor] = useState(null);
  const [hasMoreOpen, setHasMoreOpen] = useState(true);
  const [loadingOpen, setLoadingOpen] = useState(false);
  const [openLoadError, setOpenLoadError] = useState('');
  const [completedCursor, setCompletedCursor] = useState(null);
  const [hasMoreCompleted, setHasMoreCompleted] = useState(true);
  const [loadingCompleted, setLoadingCompleted] = useState(false);
  const [completedLoadError, setCompletedLoadError] = useState('');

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
    Promise.all([getOpenTicketsPage({ pageSize: 100 }), getActiveTechnicians()])
      .then(([page, loadedTechnicians]) => {
        setTickets(page.tickets);
        setOpenCursor(page.cursor);
        setHasMoreOpen(page.hasMore);
        setTechnicians(loadedTechnicians);
      })
      .catch((requestError) => {
        setError(requestError.message || 'Unable to load service requests.');
      })
      .finally(() => setLoading(false));
  }, []);

  async function loadMoreOpen() {
    if (loadingOpen || !hasMoreOpen) return;
    setLoadingOpen(true);
    setOpenLoadError('');
    try {
      const page = await getOpenTicketsPage({ cursor: openCursor, pageSize: 100 });
      setTickets((current) => {
        const byId = new Map(current.map((ticket) => [ticket.id, ticket]));
        page.tickets.forEach((ticket) => byId.set(ticket.id, { ...byId.get(ticket.id), ...ticket }));
        return [...byId.values()];
      });
      setOpenCursor(page.cursor);
      setHasMoreOpen(page.hasMore);
    } catch (loadError) {
      setOpenLoadError(loadError.message || 'Unable to load more active requests.');
    } finally {
      setLoadingOpen(false);
    }
  }

  async function loadMoreCompleted() {
    if (loadingCompleted || !hasMoreCompleted) return;
    setLoadingCompleted(true);
    setCompletedLoadError('');
    try {
      const page = await getCompletedTicketsPage({ cursor: completedCursor, pageSize: 25 });
      setTickets((current) => {
        const byId = new Map(current.map((ticket) => [ticket.id, ticket]));
        page.tickets.forEach((ticket) => byId.set(ticket.id, { ...byId.get(ticket.id), ...ticket }));
        return [...byId.values()];
      });
      setCompletedCursor(page.cursor);
      setHasMoreCompleted(page.hasMore);
    } catch (loadError) {
      setCompletedLoadError(loadError.message || 'Unable to load completed requests.');
    } finally {
      setLoadingCompleted(false);
    }
  }

  async function loadRequestHistory(ticketId) {
    const current = tickets.find((item) => item.id === ticketId);
    if (!current || current.historyLoaded || current.historyLoading) return;
    setTickets((items) => items.map((item) => item.id === ticketId ? { ...item, historyLoading: true } : item));
    try {
      const history = await getTicketHistory(ticketId);
      setTickets((items) => items.map((item) => item.id === ticketId
        ? { ...item, ...history, historyLoaded: true, historyLoading: false }
        : item));
    } catch (historyError) {
      setTickets((items) => items.map((item) => item.id === ticketId ? { ...item, historyLoading: false } : item));
      setError(historyError.message || 'Unable to load request history.');
    }
  }

  async function clearRequest(ticketId, entry) {
    setError('');
    setClearingId(ticketId);

    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');

      const timeEntry = await clearTicket(ticket, entry, serviceTypeSettings);

      const allWorkLog = [...(ticket.timeEntries || []), ...(timeEntry ? [timeEntry] : [])];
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

      const syncResult = await syncTicketWorkLogs({
        // Pass the committed status so the sync can retry a previously logged
        // tuning date even when the user clears the request without new hours.
        ticket: { ...ticket, status: 'cleared' },
        piano: ticket.piano,
        entries: allWorkLog,
        technicians,
        serviceTypeSettings,
      });
      if (syncResult.status === 'synced') {
        const syncedIds = new Set(syncResult.entries.map((entry) => entry.id));
        setTickets((current) => current.map((item) => item.id === ticket.id
          ? { ...item, timeEntries: (item.timeEntries || []).map((entry) => syncedIds.has(entry.id)
              ? { ...entry, gazelleHistorySyncedAt: syncResult.syncedAt }
              : entry) }
          : item));
      } else if (['failed', 'skipped'].includes(syncResult.status) && syncResult.relevant) {
        issues.push('Gazelle service history could not be updated: ' + syncResult.reason);
      }

      const clearedTicket = { ...ticket, status: 'cleared', clearedAt: new Date(), timeEntries: workLog };
      const notificationResult = await notifyServiceRequestActivity('cleared', clearedTicket, technicians);
      // A missing recipient is an expected configuration outcome for completion:
      // only report actual notification failures, not when nobody opted in.
      if (!notificationResult?.sent && !/no eligible email recipients/i.test(notificationResult?.reason || '')) {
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
        const syncResult = await syncTicketWorkLogs({
          ticket,
          piano: ticket.piano,
          entries: [timeEntry],
          technicians,
          serviceTypeSettings,
        });
        if (syncResult.status === 'synced') {
          const syncedIds = new Set(syncResult.entries.map((item) => item.id));
          setTickets((current) => current.map((item) => item.id === ticket.id
            ? { ...item, timeEntries: (item.timeEntries || []).map((item) => syncedIds.has(item.id)
                ? { ...item, gazelleHistorySyncedAt: syncResult.syncedAt }
                : item) }
            : item));
        } else if (['failed', 'skipped'].includes(syncResult.status) && syncResult.relevant) {
          setError('Hours were logged, but Gazelle service history could not be updated: ' + syncResult.reason);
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

      await reopenTicket(ticket, serviceTypeSettings);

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

      const { updates: nextNotes, ...ticketUpdates } = updates;
      if (Object.keys(ticketUpdates).length) {
        await updateTicket(ticket, ticketUpdates, serviceTypeSettings);
      }

      if (Array.isArray(nextNotes)) {
        const currentNotes = ticket.updates || [];
        const nextIds = new Set(nextNotes.map((item) => item.id));
        await Promise.all(currentNotes
          .filter((item) => !nextIds.has(item.id))
          .map((item) => deleteTicketUpdate(ticketId, item.id)));
        await Promise.all(nextNotes
          .filter((item) => {
            const previous = currentNotes.find((current) => current.id === item.id);
            return previous && (previous.note !== item.note || previous.dueDate !== item.dueDate);
          })
          .map((item) => {
            const previous = currentNotes.find((current) => current.id === item.id);
            return updateTicketUpdate(ticketId, item.id, {
              ...(previous.note !== item.note ? { note: item.note || '' } : {}),
              ...(previous.dueDate !== item.dueDate ? { dueDate: item.dueDate || '' } : {}),
            });
          }));
      }

      setTickets((current) => current.map((item) =>
        item.id === ticketId
          ? {
              ...item,
              ...ticketUpdates,
              updates: Array.isArray(nextNotes) ? nextNotes : item.updates,
              piano: ticketUpdates.pianoId && ticketUpdates.pianoId !== item.pianoId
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

      await deleteTicket(ticket, serviceTypeSettings);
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
          {activeTickets.length} active request{activeTickets.length === 1 ? '' : 's'} loaded
          {' · '}
          {clearedTickets.length} completed loaded
        </p>
      </header>

      {!loading && !error && (
        <RequestFilters pianos={pianos} tickets={tickets} onChange={setFilters} viewMode={viewMode} onViewModeChange={setViewMode} />
      )}
      {loading && <p>Loading service requests...</p>}
      {error && <p className="error">{error}</p>}

      {!loading && !error && !activeTickets.length && !clearedTickets.length && (
        <p>No loaded requests match the selected filters. Use the buttons below to load more active or completed requests.</p>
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
              onExpandRequest={loadRequestHistory}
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
              <p>Completed work, newest completed first</p>
            </div>
            <span className="request-history-group-count">{clearedTickets.length}</span>
          </header>
          <div className="request-history-group-list">
            <RequestGroup
              pianos={pianos}
              tickets={[...clearedTickets].sort((a, b) => {
                const completedTimestamp = (value) => {
                  if (typeof value?.toDate === 'function') return value.toDate().getTime();
                  const parsed = value ? new Date(value).getTime() : 0;
                  return Number.isFinite(parsed) ? parsed : 0;
                };
                const completedDifference = completedTimestamp(b.clearedAt) - completedTimestamp(a.clearedAt);
                if (completedDifference) return completedDifference;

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
              onExpandRequest={loadRequestHistory}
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
              onExpandRequest={loadRequestHistory}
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
              onExpandRequest={loadRequestHistory}
              onLogTime={logTime}
              loggingId={loggingId}
              onReopen={reopenRequest}
            />
          </div>
        </section>
      )}

      {openLoadError && <p className="error">{openLoadError}</p>}
      {!loading && !error && hasMoreOpen && (
        <div className="completed-requests-load-more active-requests-load-more">
          <button type="button" className="clear-request-button" onClick={loadMoreOpen} disabled={loadingOpen}>
            {loadingOpen ? 'Loading active requests…' : 'Load more active requests'}
          </button>
        </div>
      )}
      {!loading && !error && !hasMoreOpen && activeTickets.length > 0 && (
        <p>All active requests have been loaded.</p>
      )}

      {completedLoadError && <p className="error">{completedLoadError}</p>}

      {!loading && !error && hasMoreCompleted && (
        <div className="completed-requests-load-more">
          <button type="button" className="clear-request-button" onClick={loadMoreCompleted} disabled={loadingCompleted}>
            {loadingCompleted ? 'Loading completed requests…' : 'Load completed requests'}
          </button>
        </div>
      )}
      {!loading && !error && !hasMoreCompleted && clearedTickets.length > 0 && (
        <p >All completed requests have been loaded.</p>
      )}
    </main>
  );
}
