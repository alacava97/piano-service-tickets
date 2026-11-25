import { useEffect, useMemo, useState } from 'react';
import { auth } from '../firebase';
import TicketForm from '../components/TicketForm';
import RequestGroup from '../components/RequestGroup';
import { getActiveTechnicians } from '../services/technicians';
import { getServiceRequestEmailRecipients, notifyServiceRequestActivity } from '../services/messaging';
import { syncTicketWorkLogs } from '../services/requestActions';
import { deletePiano, getPianoById, getPianos, updatePiano } from '../services/pianos';
import {
  addTicketUpdate,
  clearTicket,
  createTickets,
  deleteTicket,
  getOpenTicketsPage,
  getCompletedTicketsPage,
  getTicketHistory,
  logTicketTime,
  reopenTicket,
  updateTicket,
} from '../services/tickets';
import { getServiceRequestSettings } from '../services/settings';
import { defaultServiceTypeSettings, isTuningService } from '../constants/serviceTypes';

function displayServiceType(ticket) {
  return ticket.serviceType === 'Other' && ticket.otherServiceType
    ? ticket.otherServiceType
    : ticket.serviceType || 'Service request';
}

export default function ServiceRequestPage({ pianoId = '', externalPiano = null, onNavigate }) {
  const [pianos, setPianos] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [activeCursor, setActiveCursor] = useState(null);
  const [hasMoreActive, setHasMoreActive] = useState(false);
  const [loadingMoreActive, setLoadingMoreActive] = useState(false);
  const [activeLoadError, setActiveLoadError] = useState('');
  const [completedCursor, setCompletedCursor] = useState(null);
  const [hasMoreCompleted, setHasMoreCompleted] = useState(true);
  const [loadingCompleted, setLoadingCompleted] = useState(false);
  const [completedLoadError, setCompletedLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submissionStage, setSubmissionStage] = useState('');
  const [requestActionStage, setRequestActionStage] = useState({ ticketId: '', message: '' });
  const [defaultDueDays, setDefaultDueDays] = useState(14);
  const [serviceTypeSettings, setServiceTypeSettings] = useState([]);
  const [selectedPianoId, setSelectedPianoId] = useState(externalPiano?.id || pianoId);
  const requestPianoId = pianoId || selectedPianoId;
  const [showForm, setShowForm] = useState(false);
  const [editingPiano, setEditingPiano] = useState(false);
  const [pianoSaving, setPianoSaving] = useState(false);
  const [deletingPiano, setDeletingPiano] = useState(false);
  const [pianoForm, setPianoForm] = useState({ make: '', model: '', serialNumber: '', location: '' });
  const [technicians, setTechnicians] = useState([]);
  const [clearingId, setClearingId] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [loggingId, setLoggingId] = useState('');
  const [historyLoadingIds, setHistoryLoadingIds] = useState(() => new Set());

  useEffect(() => {
    setSelectedPianoId(externalPiano?.id || pianoId);
    setShowForm(false);
    setError('');
    setSuccess('');
  }, [pianoId]);

  useEffect(() => {
    let cancelled = false;

    const pianoLoad = externalPiano
      ? Promise.resolve([externalPiano])
      : pianoId
        ? getPianoById(pianoId).then((piano) => piano ? [piano] : [])
        : getPianos();

    pianoLoad
      .then((loadedPianos) => {
        if (!cancelled) setPianos(loadedPianos);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Unable to load piano records.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    getActiveTechnicians()
      .then((loadedTechnicians) => { if (!cancelled) setTechnicians(loadedTechnicians); })
      .catch(() => { /* Request actions remain available if technician loading fails. */ });

    // Fetch the shared settings document once rather than calling both
    // getServiceTypes() and getServiceRequestSettings() separately.
    getServiceRequestSettings()
      .then((settings) => {
        if (cancelled) return;
        const configuredTypes = Array.isArray(settings.serviceTypes) && settings.serviceTypes.length
          ? settings.serviceTypes.map((item) => ({
              name: String(item.name || ''),
              category: ['Tech', 'Case', 'Other'].includes(item.category) ? item.category : 'Other',
              isTuning: item.isTuning === true,
              triggerMultiple: item.triggerMultiple === true || (item.triggerMultiple === undefined && Array.isArray(item.triggers) && item.triggers.length > 0),
              triggers: Array.isArray(item.triggers) ? item.triggers.filter((name) => typeof name === 'string') : [],
            })).filter((item) => item.name)
          : defaultServiceTypeSettings.map((item) => ({ ...item, triggers: [...item.triggers] }));
        setServiceTypeSettings(configuredTypes);
        if (Number.isInteger(Number(settings.defaultDueDays)) && Number(settings.defaultDueDays) >= 0) {
          setDefaultDueDays(Number(settings.defaultDueDays));
        }
      })
      .catch(() => {
        // Keep the established defaults when settings are unavailable.
      });

    return () => { cancelled = true; };
  }, [externalPiano, pianoId]);

  useEffect(() => {
    if (loading) return undefined;
    let cancelled = false;
    if (!requestPianoId) {
      setTickets([]);
      setTicketsLoading(false);
      return () => { cancelled = true; };
    }
    const pianoIds = [...new Set([requestPianoId, externalPiano?.gazelleId].filter(Boolean))];
    setTicketsLoading(true);
    setTickets([]);
    setActiveCursor(null);
    setHasMoreActive(false);
    setActiveLoadError('');
    setCompletedCursor(null);
    setHasMoreCompleted(true);
    getOpenTicketsPage({ pageSize: 100, pianoIds })
      .then((page) => {
        if (!cancelled) {
          // The initial read can finish after a request is submitted. Merge its
          // snapshot with current state so it cannot erase a newly added request.
          setTickets((current) => {
            const merged = new Map(page.tickets.map((ticket) => [ticket.id, ticket]));
            current.forEach((ticket) => {
              if (!merged.has(ticket.id)) merged.set(ticket.id, ticket);
              else merged.set(ticket.id, { ...merged.get(ticket.id), ...ticket });
            });
            return [...merged.values()];
          });
          setActiveCursor(page.cursor);
          setHasMoreActive(page.hasMore);
        }
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Unable to load active service requests.');
      })
      .finally(() => {
        if (!cancelled) setTicketsLoading(false);
      });

    return () => { cancelled = true; };
  }, [loading, requestPianoId, externalPiano?.gazelleId]);

  async function expandRequest(requestId) {
    const request = tickets.find((item) => item.id === requestId);
    if (!request || request.historyLoaded || historyLoadingIds.has(requestId)) return;
    setHistoryLoadingIds((current) => new Set(current).add(requestId));
    try {
      const history = await getTicketHistory(requestId);
      setTickets((current) => current.map((item) => item.id === requestId
        ? { ...item, ...history, historyLoaded: true }
        : item));
    } catch (historyError) {
      setError(historyError.message || 'Unable to load request details.');
    } finally {
      setHistoryLoadingIds((current) => {
        const next = new Set(current);
        next.delete(requestId);
        return next;
      });
    }
  }

  async function loadMoreActive() {
    if (loadingMoreActive || !hasMoreActive || !requestPianoId) return;
    const pianoIds = [...new Set([requestPianoId, externalPiano?.gazelleId].filter(Boolean))];
    setLoadingMoreActive(true);
    setActiveLoadError('');
    try {
      const page = await getOpenTicketsPage({ cursor: activeCursor, pageSize: 100, pianoIds });
      setTickets((current) => {
        const byId = new Map(current.map((ticket) => [ticket.id, ticket]));
        page.tickets.forEach((ticket) => byId.set(ticket.id, { ...byId.get(ticket.id), ...ticket }));
        return [...byId.values()];
      });
      setActiveCursor(page.cursor);
      setHasMoreActive(page.hasMore);
    } catch (loadError) {
      setActiveLoadError(loadError.message || 'Unable to load more active requests.');
    } finally {
      setLoadingMoreActive(false);
    }
  }

  async function loadMoreCompleted() {
    if (loadingCompleted || !hasMoreCompleted || !requestPianoId) return;
    const pianoIds = [...new Set([requestPianoId, externalPiano?.gazelleId].filter(Boolean))];
    setLoadingCompleted(true);
    setCompletedLoadError('');
    try {
      const page = await getCompletedTicketsPage({ cursor: completedCursor, pageSize: 25, pianoIds });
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

  const selectedPiano = pianos.find((piano) => piano.id === selectedPianoId);
  const pianoTickets = useMemo(
    () => tickets
      .filter((ticket) => ticket.pianoId === selectedPianoId ||
        (selectedPiano?.source === 'gazelle' && String(ticket.pianoId || '') === String(selectedPiano.gazelleId || '')))
      .sort((a, b) => {
        const dateValue = (ticket) => {
          const value = ticket.createdAt;
          if (typeof value?.toDate === 'function') return value.toDate().getTime();
          const date = value ? new Date(value).getTime() : 0;
          return Number.isFinite(date) ? date : 0;
        };
        return dateValue(b) - dateValue(a);
      }),
    [tickets, selectedPianoId, selectedPiano?.source, selectedPiano?.gazelleId]
  );
  const openTickets = pianoTickets.filter((ticket) => ticket.status === 'open');
  const [statusFilter, setStatusFilter] = useState('all');
  const [serviceTypeFilter, setServiceTypeFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [completedFrom, setCompletedFrom] = useState('');
  const [completedThrough, setCompletedThrough] = useState('');

  const serviceTypeOptions = [...new Set(pianoTickets.map(displayServiceType))].sort((a, b) => a.localeCompare(b));
  const filteredTickets = useMemo(() => {
    const timestamp = (value) => {
      if (typeof value?.toDate === 'function') return value.toDate().getTime();
      const parsed = value ? new Date(value).getTime() : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    };

    return pianoTickets
      .filter((ticket) => {
        const active = ticket.status === 'open';
        if (statusFilter === 'active' && !active) return false;
        if (statusFilter === 'closed' && active) return false;
        if (serviceTypeFilter !== 'all' && displayServiceType(ticket) !== serviceTypeFilter) return false;

        const created = timestamp(ticket.createdAt);
        if (dateFrom && created < new Date(dateFrom + 'T00:00:00').getTime()) return false;
        if (dateTo && created > new Date(dateTo + 'T23:59:59.999').getTime()) return false;
        if (completedFrom || completedThrough) {
          if (!ticket.clearedAt) return false;
          const completed = timestamp(ticket.clearedAt);
          if (completedFrom && completed < new Date(completedFrom + 'T00:00:00').getTime()) return false;
          if (completedThrough && completed > new Date(completedThrough + 'T23:59:59.999').getTime()) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Keep active requests first. Completed requests are newest-completed first.
        const activeOrder = Number(b.status === 'open') - Number(a.status === 'open');
        if (activeOrder) return activeOrder;
        if (a.status !== 'open' && b.status !== 'open') {
          return timestamp(b.clearedAt) - timestamp(a.clearedAt);
        }
        const dueDateA = String(a.dueDate || '9999-12-31');
        const dueDateB = String(b.dueDate || '9999-12-31');
        const dueDateOrder = dueDateA.localeCompare(dueDateB);
        if (dueDateOrder) return dueDateOrder;
        const priorityA = Number.isFinite(Number(a.priority)) ? Number(a.priority) : Number.POSITIVE_INFINITY;
        const priorityB = Number.isFinite(Number(b.priority)) ? Number(b.priority) : Number.POSITIVE_INFINITY;
        return priorityA - priorityB;
      });
  }, [pianoTickets, statusFilter, serviceTypeFilter, dateFrom, dateTo, completedFrom, completedThrough]);

  function startEditingPiano() {
    setPianoForm({ make: selectedPiano?.make || '', model: selectedPiano?.model || '', serialNumber: selectedPiano?.serialNumber || '', location: selectedPiano?.location || '' });
    setEditingPiano(true);
    setError('');
    setSuccess('');
  }

  async function handleDeletePiano() {
    if (!selectedPiano || !window.confirm('Delete this piano record?')) return;
    setError('');
    setDeletingPiano(true);
    try {
      await deletePiano(selectedPiano.id);
      onNavigate?.('/pianos');
    } catch (deleteError) {
      setError(deleteError.message || 'Unable to delete the piano record.');
    } finally {
      setDeletingPiano(false);
    }
  }

  async function savePiano(event) {
    event.preventDefault();
    if (!selectedPiano) return;
    setError('');
    setPianoSaving(true);
    try {
      const updated = await updatePiano(selectedPiano.id, {
        make: pianoForm.make.trim(),
        model: pianoForm.model.trim(),
        serialNumber: pianoForm.serialNumber.trim(),
        location: pianoForm.location.trim(),
      });
      setPianos((current) => current.map((piano) => piano.id === updated.id ? updated : piano));
      setEditingPiano(false);
      setSuccess('Piano record updated.');
    } catch (saveError) {
      setError(saveError.message || 'Unable to update the piano record.');
    } finally {
      setPianoSaving(false);
    }
  }

  async function clearRequest(ticketId, entry) {
    setError('');
    setSuccess('');
    setClearingId(ticketId);
    setRequestActionStage({ ticketId, message: entry ? 'Saving work log to the database…' : 'Updating request status…' });
    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');
      const timeEntry = await clearTicket(ticket, entry, serviceTypeSettings);
      setRequestActionStage({ ticketId, message: 'Updating request status…' });
      const allWorkLog = [...(ticket.timeEntries || []), ...(timeEntry ? [timeEntry] : [])];
      const workLog = allWorkLog.map((item) => ({
        ...item,
        technicianName: technicians.find((technician) => technician.id === item.technicianId)?.name || item.technicianName || item.technicianId || '',
      }));
      const clearedTicket = {
        ...ticket,
        piano: ticket.piano || pianos.find((piano) => piano.id === ticket.pianoId) || null,
        status: 'cleared',
        clearedAt: new Date(),
        timeEntries: workLog,
      };
      // Reflect the successful database write immediately; external sync and email may take longer.
      setTickets((current) => current.map((item) => item.id === ticketId
        ? { ...item, ...clearedTicket, clearedAt: { toDate: () => new Date() } }
        : item));

      const confirmations = [];
      const issues = [];
      const piano = clearedTicket.piano;
      const isTuning = isTuningService(ticket, serviceTypeSettings);

      setRequestActionStage({ ticketId, message: 'Recording service history in Gazelle…' });
      const syncResult = await syncTicketWorkLogs({
        ticket: clearedTicket,
        piano,
        entries: allWorkLog,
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
        confirmations.push('Gazelle service history recorded.');
        if (isTuning && syncResult.result?.lastTunedUpdated) {
          confirmations.push('Gazelle last-tuned date updated.');
        }
        if (isTuning && syncResult.result?.warning) {
          issues.push(syncResult.result.lastTunedUpdated
            ? 'Gazelle was updated, but the ticketing app cache could not be fully refreshed: ' + syncResult.result.warning
            : 'Service history was recorded, but the Gazelle last-tuned date could not be updated: ' + syncResult.result.warning);
        }
      } else if (['failed', 'skipped'].includes(syncResult.status) && syncResult.relevant) {
        issues.push('Request was cleared, but Gazelle service history could not be updated: ' + syncResult.reason);
      }

      // Skip the notification service entirely unless at least one recipient
      // is eligible. This uses the same eligibility resolver as the service.
      const emailEligibility = getServiceRequestEmailRecipients('cleared', clearedTicket, technicians);
      if (emailEligibility.hasRecipients) {
        setRequestActionStage({ ticketId, message: 'Sending email notifications…' });
        // Email delivery is separate from the database write. Neither external
        // integration failure should undo a successfully cleared ticket.
        const notificationResult = await notifyServiceRequestActivity('cleared', clearedTicket, technicians);
        if (notificationResult?.sent) {
          confirmations.push(`Email notification sent to ${notificationResult.recipientCount} recipient${notificationResult.recipientCount === 1 ? '' : 's'}.`);
        } else if (!notificationResult?.skipped) {
          issues.push('Email notification was not sent: ' + (notificationResult?.reason || 'The email service did not confirm delivery.'));
        }
      }

      if (issues.length) {
        setError('Request was cleared. ' + [...confirmations, ...issues].join(' '));
      } else {
        setSuccess('Request cleared. ' + confirmations.join(' '));
      }
      return true;
    } catch (actionError) {
      setError(actionError.message || 'Unable to clear the service request.');
      return false;
    } finally { setClearingId(''); setRequestActionStage({ ticketId: '', message: '' }); }
  }

  async function logTime(ticketId, entry) {
    setError('');
    setLoggingId(ticketId);
    setRequestActionStage({ ticketId, message: 'Saving work log to the database…' });
    try {
      const timeEntry = await logTicketTime(ticketId, entry);
      setTickets((current) => current.map((item) => item.id === ticketId
        ? { ...item, timeEntries: [...(item.timeEntries || []), timeEntry] }
        : item));
      const ticket = tickets.find((item) => item.id === ticketId);
      if (ticket) {
        setRequestActionStage({ ticketId, message: 'Recording service history in Gazelle…' });
        const piano = ticket.piano || pianos.find((item) => item.id === ticket.pianoId) || externalPiano || null;
        const syncResult = await syncTicketWorkLogs({
          ticket,
          piano,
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
          setSuccess('Hours logged. Gazelle service history recorded.' +
            (isTuningService(ticket, serviceTypeSettings) && syncResult.result?.lastTunedUpdated ? ' Last-tuned date updated.' : ''));
        } else if (['failed', 'skipped'].includes(syncResult.status) && syncResult.relevant) {
          setError('Hours were logged, but Gazelle service history could not be updated: ' + syncResult.reason);
        }
      }

      return true;
    } catch (actionError) {
      setError(actionError.message || 'Unable to log service time.');
      return false;
    } finally { setLoggingId(''); setRequestActionStage({ ticketId: '', message: '' }); }
  }

  async function reopenRequest(ticketId) {
    setError('');
    setUpdatingId(ticketId);
    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');
      await reopenTicket(ticket, serviceTypeSettings);
      setTickets((current) => current.map((item) => item.id === ticketId ? { ...item, status: 'open', clearedAt: null } : item));
      return true;
    } catch (actionError) {
      setError(actionError.message || 'Unable to reopen the service request.');
      return false;
    } finally { setUpdatingId(''); }
  }

  async function updateRequest(ticketId, updates) {
    setError('');
    setUpdatingId(ticketId);
    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');
      await updateTicket(ticket, updates, serviceTypeSettings);
      // Update this row immediately without rereading every request and history entry.
      setTickets((current) => current.map((item) => item.id === ticketId
        ? { ...item, ...updates }
        : item));
      return true;
    } catch (actionError) {
      setError(actionError.message || 'Unable to update the service request.');
      return false;
    } finally { setUpdatingId(''); }
  }

  async function deleteRequest(ticketId) {
    setError('');
    setDeletingId(ticketId);
    try {
      const ticket = tickets.find((item) => item.id === ticketId);
      if (!ticket) throw new Error('Service request not found.');
      await deleteTicket(ticket, serviceTypeSettings);
      setTickets((current) => current.filter((item) => item.id !== ticketId));
    } catch (actionError) {
      setError(actionError.message || 'Unable to delete the service request.');
    } finally { setDeletingId(''); }
  }

  async function submitRequest(form, context) {
    const authenticatedUser = auth.currentUser;
    const submitterName = authenticatedUser?.displayName?.trim() || authenticatedUser?.email?.trim() || '';
    const submitterEmail = authenticatedUser?.email?.trim() || '';
    const createdTicketsForNotification = [];
    const submittedTickets = [];
    const submittedUpdates = [];
    setError('');
    setSuccess('');
    setSubmitting(true);
    setSubmissionStage('Writing request to the database…');
    try {
      if (context.existingGeneratedTicket) {
        const matchingRequests = context.existingGeneratedTickets?.length
          ? context.existingGeneratedTickets
          : [context.existingGeneratedTicket];

        const addedUpdates = await Promise.all(matchingRequests.map((ticket) => addTicketUpdate(ticket.id, {
          dueDate: form.dueDate || '',
          note: form.notes.trim(),
          submitterName,
          submitterEmail,
        })));
        matchingRequests.forEach((ticket, index) => submittedUpdates.push({
          ticketId: ticket.id,
          update: addedUpdates[index],
        }));

        // A trigger can contain several service types. Preserve existing active
        // requests by appending an update, while creating any triggered types
        // that do not yet have an active request.
        const existingTypeNames = new Set(matchingRequests.map((ticket) => ticket.serviceType));
        const missingTypes = context.generatedTypes.filter((type) => !existingTypeNames.has(type));
        if (missingTypes.length) {
          const date = new Date();
          date.setDate(date.getDate() + context.defaultDueDays);
          const defaultDueDate = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
          const createdTickets = await createTickets({
            pianoId: form.pianoId,
            serviceTypes: missingTypes,
            dueDate: form.dueDate || defaultDueDate,
            priority: form.priority,
            notes: form.notes.trim(),
            submitterName,
            submitterEmail,
            requestConfirmationEmail: form.requestConfirmationEmail,
            serviceTypeSettings,
          });
          const newlyCreated = createdTickets.filter((item) => !item.mergedIntoExisting);
          createdTicketsForNotification.push(...newlyCreated);
          submittedTickets.push(...newlyCreated);
        }
      } else if (context.existingTicket) {
        const addedUpdate = await addTicketUpdate(context.existingTicket.id, {
          dueDate: form.dueDate || '',
          note: form.notes.trim(),
          submitterName,
          submitterEmail,
        });
        submittedUpdates.push({ ticketId: context.existingTicket.id, update: addedUpdate });
      } else {
        const date = new Date();
        date.setDate(date.getDate() + context.defaultDueDays);
        const defaultDueDate = [
          date.getFullYear(),
          String(date.getMonth() + 1).padStart(2, '0'),
          String(date.getDate()).padStart(2, '0'),
        ].join('-');

        const createdTickets = await createTickets({
          pianoId: form.pianoId,
          serviceTypes: context.triggerMultiple ? context.generatedTypes : [form.serviceType],
          dueDate: form.dueDate || defaultDueDate,
          priority: form.priority,
          notes: form.notes.trim(),
          submitterName,
          submitterEmail,
          requestConfirmationEmail: form.requestConfirmationEmail,
          serviceTypeSettings,
        });
        const newlyCreated = createdTickets.filter((item) => !item.mergedIntoExisting);
        createdTicketsForNotification.push(...newlyCreated);
        submittedTickets.push(...newlyCreated);
      }

      // The database write above is the success point. Do not keep the form
      // spinning while a separate list refresh or email bridge is slow.
      setTickets((current) => {
        const next = new Map(current.map((ticket) => [ticket.id, ticket]));
        submittedTickets.forEach((ticket) => next.set(ticket.id, {
          ...ticket,
          piano: pianos.find((piano) => piano.id === ticket.pianoId) || externalPiano || null,
          // createTickets returns a compact identifier record; preserve the
          // submitted form fields in local state so the new card can render
          // its notes and due date before the next Firestore read.
          notes: form.notes.trim(),
          dueDate: form.dueDate || (() => {
            const date = new Date();
            date.setDate(date.getDate() + (Number(context.defaultDueDays) || 0));
            return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
          })(),
          priority: Number(form.priority),
          submitterName,
          submitterEmail,
          createdAt: new Date(),
          timeEntries: [],
          updates: [],
          historyLoaded: true,
        }));
        submittedUpdates.forEach(({ ticketId, update }) => {
          const ticket = next.get(ticketId);
          if (ticket) next.set(ticketId, {
            ...ticket,
            updates: [...(ticket.updates || []), update],
            historyLoaded: false,
          });
        });
        return [...next.values()];
      });

      const submissionMessage = context.triggerMultiple
        ? 'Selected service requests created or updated successfully.'
        : context.hasExistingRequest
          ? 'Information added to the existing service request' + (context.existingGeneratedTicket ? 's.' : '.')
          : 'Service request submitted successfully.';

      // Refresh preferences after the database write so newly changed opt-ins
      // are honored and a failed/stale page-load lookup cannot silently suppress email.
      if (!createdTicketsForNotification.length) {
        setSuccess(submissionMessage + ' Email status: no new request was created, so no notification email was needed.');
      } else {
        setSubmissionStage('Checking technician email preferences…');
        try {
          const currentTechnicians = await getActiveTechnicians({ forceRefresh: true });
          setTechnicians(currentTechnicians);
          setSubmissionStage('Sending email notifications…');

          const notificationResults = await Promise.all(createdTicketsForNotification.map((createdTicket) =>
            notifyServiceRequestActivity('created', {
              ...createdTicket,
              piano: pianos.find((piano) => piano.id === createdTicket.pianoId) || externalPiano || null,
            }, currentTechnicians)
          ));

          const sentCount = notificationResults.filter((result) => result?.sent).length;
          const failedResults = notificationResults.filter((result) => !result?.sent);
          const recipientCount = notificationResults.reduce((total, result) =>
            total + (result?.sent ? Number(result.recipientCount || 0) : 0), 0);
          const uniqueReasons = [...new Set(failedResults.map((result) =>
            result?.reason || 'The email service did not confirm delivery.'
          ))];

          let emailStatus;
          if (!failedResults.length) {
            emailStatus = `Email status: sent successfully to ${recipientCount} technician recipient${recipientCount === 1 ? '' : 's'}.`;
          } else if (!sentCount) {
            emailStatus = 'Email status: not sent. ' + uniqueReasons.join(' ');
          } else {
            emailStatus = `Email status: ${sentCount} of ${createdTicketsForNotification.length} new request notification(s) sent (${recipientCount} recipient${recipientCount === 1 ? '' : 's'}). ` + uniqueReasons.join(' ');
          }
          setSuccess(submissionMessage + ' ' + emailStatus);
        } catch (notificationError) {
          console.error('Request saved, but technician preferences or email notification failed.', notificationError);
          setSuccess(submissionMessage + ' Email status: not sent because technician email preferences could not be loaded or the notification process failed. ' +
            (notificationError?.message || 'Please check the technician list and try again.'));
        }
      }

      // Keep the form and its submitting indicator visible until the request
      // write and all notification work have completed.
      setShowForm(false);
      return true;
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit the service request.');
      return false;
    } finally {
      setSubmitting(false);
      setSubmissionStage('');
    }
  }

  return (
    <main className="app">
      <header className="page-header">
        {(pianoId || externalPiano) && <a href={externalPiano ? '/gazelle-pianos' : '/pianos'} className="back-to-pianos-link" onClick={(event) => { event.preventDefault(); onNavigate?.(externalPiano ? '/gazelle-pianos' : '/pianos'); }}>← Back to {externalPiano ? 'Gazelle Pianos' : 'Pianos'}</a>}
        <h1>{(pianoId || externalPiano) && selectedPiano
          ? [selectedPiano.make, selectedPiano.model, selectedPiano.serialNumber ? `— ${selectedPiano.serialNumber}` : ''].filter(Boolean).join(' ') || 'Selected piano'
          : 'Service Requests'}</h1>
        {!pianoId && !externalPiano && <p>Select a piano to view its complete service-request history or submit a new request.</p>}
      </header>

      {!pianoId && <section className="service-request-form" aria-labelledby="piano-select-heading">
        <div className="form-field">
          <label id="piano-select-heading" htmlFor="request-piano-select">Select a piano</label>
          <select
            id="request-piano-select"
            value={selectedPianoId}
            onChange={(event) => {
              setSelectedPianoId(event.target.value);
              setShowForm(false);
              setSuccess('');
              setError('');
            }}
            disabled={loading}
          >
            <option value="">{loading ? 'Loading piano records…' : 'Choose a piano'}</option>
            {pianos
              .slice()
              .sort((a, b) => [a.make, a.model, a.serialNumber].filter(Boolean).join(' ').localeCompare([b.make, b.model, b.serialNumber].filter(Boolean).join(' ')))
              .map((piano) => (
                <option key={piano.id} value={piano.id}>
                  {[[piano.make, piano.model].filter(Boolean).join(' '), piano.serialNumber ? `— ${piano.serialNumber}` : '', piano.location]
                    .filter(Boolean).join(' · ') || 'Piano record'}
                </option>
              ))}
          </select>
        </div>
      </section>}

      {error && <p className="error" role="alert">{error}</p>}
      {success && <p className="success" role="status">{success}</p>}

      {selectedPiano && (
        <section className="request-history-section">
          <div className="request-section-header piano-detail-header">
            <div>
              <p>Location: {selectedPiano.location || '—'}</p>
            </div>
            <div className="piano-detail-actions">
              <button type="button" className="submit-button" onClick={() => { setShowForm((visible) => !visible); setError(''); setSuccess(''); }} disabled={loading}>{showForm ? 'Cancel request' : 'New request'}</button>
              {!externalPiano && <button type="button" className="clear-request-button" onClick={editingPiano ? () => setEditingPiano(false) : startEditingPiano}>{editingPiano ? 'Cancel edit' : 'Edit piano record'}</button>}
              {pianoId && !externalPiano && <button type="button" className="clear-request-button" onClick={handleDeletePiano} disabled={deletingPiano}>{deletingPiano ? 'Deleting…' : 'Delete piano'}</button>}
            </div>
          </div>
          {editingPiano && !externalPiano && (
            <form className="service-request-form piano-detail-edit-form" onSubmit={savePiano}>
              <div className="form-row">
                <div className="form-field"><label htmlFor="detail-piano-make">Make</label><input id="detail-piano-make" value={pianoForm.make} onChange={(event) => setPianoForm((form) => ({ ...form, make: event.target.value }))} required /></div>
                <div className="form-field"><label htmlFor="detail-piano-model">Model</label><input id="detail-piano-model" value={pianoForm.model} onChange={(event) => setPianoForm((form) => ({ ...form, model: event.target.value }))} required /></div>
                <div className="form-field"><label htmlFor="detail-piano-serial">Serial number</label><input id="detail-piano-serial" value={pianoForm.serialNumber} onChange={(event) => setPianoForm((form) => ({ ...form, serialNumber: event.target.value }))} required /></div>
                <div className="form-field"><label htmlFor="detail-piano-location">Location</label><select id="detail-piano-location" value={pianoForm.location} onChange={(event) => setPianoForm((form) => ({ ...form, location: event.target.value }))}><option value="">Select a location</option>{[...new Set(pianos.map((piano) => piano.location).filter(Boolean))].map((location) => <option key={location} value={location}>{location}</option>)}</select></div>
              </div>
              <div className="piano-detail-actions"><button className="submit-button" type="submit" disabled={pianoSaving}>{pianoSaving ? 'Saving…' : 'Save piano record'}</button><button className="clear-request-button" type="button" onClick={() => setEditingPiano(false)} disabled={pianoSaving}>Cancel</button></div>
            </form>
          )}

          {showForm && (
            <TicketForm
              key={selectedPianoId}
              initialPianoId={selectedPianoId}
              pianoLocked
              pianos={pianos}
              loading={loading}
              mode="create"
              existingTickets={openTickets}
              serviceTypeSettings={serviceTypeSettings}
              defaultDueDays={defaultDueDays}
              error={error}
              saving={submitting}
              submissionStage={submissionStage}
              onSubmit={submitRequest}
              onPianoChange={setSelectedPianoId}
            />
          )}

          {(pianoId || externalPiano) && (
          <section className="service-history-filters" aria-labelledby="service-history-filters-heading">
            <details className="service-history-filters-dropdown">
              <summary className="request-filters-summary" id="service-history-filters-heading">
                <span>Filters</span>
                <span className="service-history-filter-count">{[statusFilter !== 'all', serviceTypeFilter !== 'all', dateFrom, dateTo, completedFrom, completedThrough].filter(Boolean).length ? `${[statusFilter !== 'all', serviceTypeFilter !== 'all', dateFrom, dateTo, completedFrom, completedThrough].filter(Boolean).length} active` : 'All requests'}</span>
              </summary>
              <div className="history-filter-grid">
                <div className="form-field">
                  <label htmlFor="history-status-filter">Request status</label>
                  <select id="history-status-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                    <option value="all">All requests</option>
                    <option value="active">Active only</option>
                    <option value="closed">Completed / closed only</option>
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="history-type-filter">Service type</label>
                  <select id="history-type-filter" value={serviceTypeFilter} onChange={(event) => setServiceTypeFilter(event.target.value)}>
                    <option value="all">All service types</option>
                    {serviceTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="history-date-from">Submitted from</label>
                  <input id="history-date-from" type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} />
                </div>
                <div className="form-field">
                  <label htmlFor="history-date-to">Submitted through</label>
                  <input id="history-date-to" type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} />
                </div>
                <div className="form-field">
                  <label htmlFor="history-completed-from">Completed from</label>
                  <input id="history-completed-from" type="date" max={completedThrough || undefined} value={completedFrom} onChange={(event) => setCompletedFrom(event.target.value)} />
                </div>
                <div className="form-field">
                  <label htmlFor="history-completed-through">Completed through</label>
                  <input id="history-completed-through" type="date" min={completedFrom || undefined} value={completedThrough} onChange={(event) => setCompletedThrough(event.target.value)} />
                </div>
              </div>
              <div className="history-filter-summary">
                <p className="history-filter-count">Showing {filteredTickets.length} of {pianoTickets.length} loaded requests</p>
                <p className="history-active-count">{openTickets.length} active · {pianoTickets.length - openTickets.length} completed loaded</p>
              </div>
              {(statusFilter !== 'all' || serviceTypeFilter !== 'all' || dateFrom || dateTo || completedFrom || completedThrough) && (
                <button type="button" className="clear-request-button" onClick={() => { setStatusFilter('all'); setServiceTypeFilter('all'); setDateFrom(''); setDateTo(''); setCompletedFrom(''); setCompletedThrough(''); }}>
                  Clear filters
                </button>
              )}
            </details>
          </section>
          )}

          {ticketsLoading ? (
            <p>Loading service request history…</p>
          ) : !pianoTickets.length ? (
            <p>No active requests are loaded for this piano. Use the button below to load completed history.</p>
          ) : !filteredTickets.length ? (
            <p>No requests match the selected filters.</p>
          ) : (
            <div className="piano-request-history">
              {[
                { key: 'active', title: 'Active requests', description: 'Work that still needs attention', items: filteredTickets.filter((ticket) => ticket.status === 'open') },
                { key: 'completed', title: 'Completed & closed requests', description: 'Previously serviced or closed requests', items: filteredTickets.filter((ticket) => ticket.status !== 'open') },
              ].map((group) => group.items.length > 0 && (
                <section className={`request-history-group request-history-group--${group.key}`} key={group.key} aria-labelledby={`history-group-${group.key}`}>
                  <header className="request-history-group-header">
                    <div>
                      <h3 id={`history-group-${group.key}`}>{group.title}</h3>
                      <p>{group.description}</p>
                    </div>
                    <span className="request-history-group-count">{group.items.length}</span>
                  </header>
                  <div className="request-history-group-list piano-history-action-list">
                    <RequestGroup
                      pianos={pianos}
                      serviceTypeSettings={serviceTypeSettings}
                      tickets={group.items}
                      defaultDueDays={defaultDueDays}
                      groupByPiano={false}
                      collapseRequests
                      active={group.key === 'active'}
                      onExpandRequest={expandRequest}
                      onClear={clearRequest}
                      clearingId={clearingId}
                      actionStage={requestActionStage}
                      onUpdate={updateRequest}
                      updatingId={updatingId}
                      onDelete={deleteRequest}
                      deletingId={deletingId}
                      technicians={technicians}
                      onLogTime={logTime}
                      loggingId={loggingId}
                      onReopen={reopenRequest}
                    />
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>
      )}

      {activeLoadError && <p className="error" role="alert">{activeLoadError}</p>}
      {!ticketsLoading && requestPianoId && hasMoreActive && (
        <div className="active-requests-load-more">
          <button type="button" className="clear-request-button" onClick={loadMoreActive} disabled={loadingMoreActive}>
            {loadingMoreActive ? 'Loading active requests…' : 'Load more active requests'}
          </button>
        </div>
      )}
      {completedLoadError && <p className="error" role="alert">{completedLoadError}</p>}
      {!ticketsLoading && requestPianoId && hasMoreCompleted && (
        <div className="completed-requests-load-more">
          <button type="button" className="clear-request-button" onClick={loadMoreCompleted} disabled={loadingCompleted}>
            {loadingCompleted ? 'Loading completed requests…' : 'Load completed requests'}
          </button>
        </div>
      )}
      {!ticketsLoading && requestPianoId && !hasMoreCompleted && pianoTickets.some((ticket) => ticket.status !== 'open') && (
        <p>All completed requests for this piano have been loaded.</p>
      )}
      {!pianoId && !selectedPianoId && !loading && !error && (
        <p>Select a piano above to see its active requests and complete history.</p>
      )}
      {(pianoId || externalPiano) && !loading && !selectedPiano && !error && (
        <p>This piano record could not be found. Return to Piano Records and select another piano.</p>
      )}
    </main>
  );
}
