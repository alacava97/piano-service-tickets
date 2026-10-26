import { useEffect, useMemo, useState } from 'react';
import { auth } from '../firebase';
import TicketForm from '../components/TicketForm';
import RequestGroup from '../components/RequestGroup';
import { getActiveTechnicians } from '../services/technicians';
import { notifyServiceRequestActivity, syncGazelleServiceHistory } from '../services/messaging';
import { deletePiano, getPianos, updatePiano } from '../services/pianos';
import {
  addTicketUpdate,
  clearTicket,
  createTickets,
  deleteTicket,
  getTickets,
  subscribeTickets,
  logTicketTime,
  markTicketTimeEntriesGazelleSynced,
  reopenTicket,
  updateTicket,
} from '../services/tickets';
import { getServiceRequestSettings, getServiceTypes } from '../services/settings';

function formatDate(value) {
  if (!value) return '—';
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString();
}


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
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submissionStage, setSubmissionStage] = useState('');
  const [requestActionStage, setRequestActionStage] = useState({ ticketId: '', message: '' });
  const [defaultDueDays, setDefaultDueDays] = useState(14);
  const [serviceTypeSettings, setServiceTypeSettings] = useState([]);
  const [selectedPianoId, setSelectedPianoId] = useState(externalPiano?.id || pianoId);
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

  useEffect(() => {
    setSelectedPianoId(externalPiano?.id || pianoId);
    setShowForm(false);
    setError('');
    setSuccess('');
  }, [pianoId]);

  useEffect(() => {
    let cancelled = false;

    getPianos()
      .then((loadedPianos) => {
        if (!cancelled) setPianos(externalPiano ? [...loadedPianos.filter((p) => p.id !== externalPiano.id), externalPiano] : loadedPianos);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Unable to load piano records.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const unsubscribeTickets = subscribeTickets(
      (loadedTickets) => {
        if (!cancelled) {
          setTickets(loadedTickets);
          setTicketsLoading(false);
        }
      },
      (loadError) => {
        if (!cancelled) {
          setError(loadError.message || 'Unable to receive live service request updates.');
          setTicketsLoading(false);
        }
      }
    );

    getActiveTechnicians()
      .then((loadedTechnicians) => { if (!cancelled) setTechnicians(loadedTechnicians); })
      .catch(() => { /* Request actions remain available if technician loading fails. */ });

    getServiceTypes()
      .then((configuredTypes) => { if (!cancelled) setServiceTypeSettings(configuredTypes); })
      .catch(() => { /* The form retains fallback types if settings are unavailable. */ });

    getServiceRequestSettings()
      .then((settings) => {
        if (!cancelled && Number.isInteger(Number(settings.defaultDueDays)) && Number(settings.defaultDueDays) >= 0) {
          setDefaultDueDays(Number(settings.defaultDueDays));
        }
      })
      .catch(() => {
        // Keep the established 14-day default when settings are unavailable.
      });

    return () => { cancelled = true; unsubscribeTickets(); };
  }, [externalPiano]);

  const selectedPiano = pianos.find((piano) => piano.id === selectedPianoId);
  const pianoTickets = useMemo(
    () => tickets
      .filter((ticket) => ticket.pianoId === selectedPianoId)
      .sort((a, b) => {
        const dateValue = (ticket) => {
          const value = ticket.createdAt;
          if (typeof value?.toDate === 'function') return value.toDate().getTime();
          const date = value ? new Date(value).getTime() : 0;
          return Number.isFinite(date) ? date : 0;
        };
        return dateValue(b) - dateValue(a);
      }),
    [tickets, selectedPianoId]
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
        // Keep active requests first; within each group, show the earliest due date,
        // then the lowest numeric priority.
        const activeOrder = Number(b.status === 'open') - Number(a.status === 'open');
        if (activeOrder) return activeOrder;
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
      const timeEntry = await clearTicket(ticket, entry);
      setRequestActionStage({ ticketId, message: 'Updating request status…' });
      const allWorkLog = [...(ticket.timeEntries || []), ...(timeEntry ? [timeEntry] : [])];
      const unsyncedWorkLog = allWorkLog.filter((item) => !item.gazelleHistorySyncedAt);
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
      const isTuning = ticket.isTuning === true ||
        serviceTypeSettings.find((item) => item.name === ticket.serviceType)?.isTuning === true ||
        ticket.serviceType === 'Tuning';

      setRequestActionStage({ ticketId, message: 'Recording service history in Gazelle…' });
      try {
        const gazelleResult = unsyncedWorkLog.length
          ? await syncGazelleServiceHistory(clearedTicket, piano || externalPiano, unsyncedWorkLog.map((item) => ({
              ...item,
              technicianName: technicians.find((technician) => technician.id === item.technicianId)?.name || item.technicianName || item.technicianId || '',
            })), isTuning)
          : { skipped: true, reason: 'All work logs have already been synced.' };
        if (!gazelleResult?.skipped) {
          await markTicketTimeEntriesGazelleSynced(ticket.id, unsyncedWorkLog);
          const syncedIds = new Set(unsyncedWorkLog.map((item) => item.id));
          setTickets((current) => current.map((item) => item.id === ticket.id
            ? { ...item, timeEntries: (item.timeEntries || []).map((entry) => syncedIds.has(entry.id) ? { ...entry, gazelleHistorySyncedAt: new Date() } : entry) }
            : item));
          confirmations.push('Gazelle service history recorded.');
          if (isTuning && gazelleResult.lastTunedUpdated) {
            confirmations.push('Gazelle last-tuned date updated.');
          }
          if (isTuning && gazelleResult.warning) {
            issues.push(gazelleResult.lastTunedUpdated
              ? 'Gazelle was updated, but the ticketing app cache could not be fully refreshed: ' + gazelleResult.warning
              : 'Service history was recorded, but the Gazelle last-tuned date could not be updated: ' + gazelleResult.warning);
          }
        } else if (piano?.source === 'gazelle' || String(ticket.pianoId || '').startsWith('gazelle__')) {
          issues.push('Request was cleared, but Gazelle service history was skipped: ' + (gazelleResult.reason || 'The piano could not be matched to Gazelle.'));
        }
      } catch (gazelleError) {
        issues.push('Gazelle service history could not be updated: ' + (gazelleError?.message || 'Unknown Gazelle error.'));
      }

      setRequestActionStage({ ticketId, message: 'Sending email notifications…' });
      // Email delivery is separate from the database write. Neither external
      // integration failure should undo a successfully cleared ticket.
      const notificationResult = await notifyServiceRequestActivity('cleared', clearedTicket, technicians);
      if (notificationResult?.sent) {
        confirmations.push(`Email notification sent to ${notificationResult.recipientCount} recipient${notificationResult.recipientCount === 1 ? '' : 's'}.`);
      } else {
        issues.push('Email notification was not sent: ' + (notificationResult?.reason || 'The email service did not confirm delivery.'));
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
        try {
          const isTuning = ticket.isTuning === true || serviceTypeSettings.find((item) => item.name === ticket.serviceType)?.isTuning === true || ticket.serviceType === 'Tuning';
          const piano = ticket.piano || pianos.find((item) => item.id === ticket.pianoId) || externalPiano || null;
          const gazelleResult = await syncGazelleServiceHistory(ticket, piano, [{
            ...timeEntry,
            technicianName: technicians.find((technician) => technician.id === timeEntry.technicianId)?.name || timeEntry.technicianId || '',
          }], isTuning);
          if (!gazelleResult?.skipped) {
            await markTicketTimeEntriesGazelleSynced(ticket.id, [timeEntry]);
            setTickets((current) => current.map((item) => item.id === ticket.id
              ? { ...item, timeEntries: (item.timeEntries || []).map((entry) => entry.id === timeEntry.id ? { ...entry, gazelleHistorySyncedAt: new Date() } : entry) }
              : item));
            setSuccess('Hours logged. Gazelle service history recorded.' + (isTuning && gazelleResult.lastTunedUpdated ? ' Last-tuned date updated.' : ''));
          } else if (piano?.source === 'gazelle') {
            setError('Hours were logged, but Gazelle service history was skipped: ' + (gazelleResult.reason || 'Unknown reason.'));
          }
        } catch (gazelleError) {
          setError('Hours were logged, but Gazelle service history could not be updated: ' + (gazelleError?.message || 'Unknown Gazelle error.'));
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
      await reopenTicket(ticket);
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
      await updateTicket(ticket, updates);
      const refreshed = await getTickets();
      setTickets(refreshed);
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
      await deleteTicket(ticket);
      setTickets((current) => current.filter((item) => item.id !== ticketId));
    } catch (actionError) {
      setError(actionError.message || 'Unable to delete the service request.');
    } finally { setDeletingId(''); }
  }

  async function submitRequest(form, context) {
    const authenticatedUser = auth.currentUser;
    const submitterName = authenticatedUser?.displayName?.trim() || authenticatedUser?.email?.trim() || '';
    const submitterEmail = authenticatedUser?.email?.trim() || '';
    const createdTicketIds = [];
    setError('');
    setSuccess('');
    setSubmitting(true);
    setSubmissionStage('Writing request to the database…');
    try {
      if (context.existingGeneratedTicket) {
        const matchingRequests = context.existingGeneratedTickets?.length
          ? context.existingGeneratedTickets
          : [context.existingGeneratedTicket];

        await Promise.all(matchingRequests.map((ticket) => addTicketUpdate(ticket.id, {
          dueDate: form.dueDate || '',
          note: form.notes.trim(),
          submitterName,
        })));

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
          createdTicketIds.push(...createdTickets.map((item) => item.id));
        }
      } else if (context.existingTicket) {
        await addTicketUpdate(context.existingTicket.id, {
          dueDate: form.dueDate || '',
          note: form.notes.trim(),
          submitterName,
        });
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
        createdTicketIds.push(...createdTickets.map((item) => item.id));
      }

      // The database write above is the success point. Do not keep the form
      // spinning while a separate list refresh or email bridge is slow.
      setShowForm(false);
      setSuccess(context.triggerMultiple
        ? 'Selected service requests created or updated successfully.'
        : context.hasExistingRequest
          ? 'Information added to the existing service request' + (context.existingGeneratedTicket ? 's.' : '.')
          : 'Service request submitted successfully.');

      // Live Firestore subscriptions normally update the list. Refresh in the
      // background as a fallback, and never let a slow read hide a successful save.
      getTickets()
        .then((refreshedTickets) => {
          setTickets(refreshedTickets);
          return Promise.all(createdTicketIds.map((createdId) => {
            const createdTicket = refreshedTickets.find((item) => item.id === createdId);
            if (!createdTicket) return Promise.resolve();
            return notifyServiceRequestActivity('created', {
              ...createdTicket,
              piano: createdTicket.piano || pianos.find((piano) => piano.id === createdTicket.pianoId) || null,
            }, technicians);
          }));
        })
        .catch((refreshError) => {
          console.warn('Service request saved, but the background list refresh failed.', refreshError);
        });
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
        <h1>{pianoId ? 'Piano Service History' : 'Service Requests'}</h1>
        <p>{pianoId ? 'Piano record and complete service-request history.' : 'Select a piano to view its complete service-request history or submit a new request.'}</p>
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
                  {[[piano.make, piano.model].filter(Boolean).join(' '), piano.serialNumber ? `S/N ${piano.serialNumber}` : '', piano.location]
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
              <h2>{[selectedPiano.make, selectedPiano.model].filter(Boolean).join(' ') || 'Selected piano'}</h2>
              <p>Serial number: {selectedPiano.serialNumber || '—'} · Location: {selectedPiano.location || '—'}</p>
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
            <h3 id="service-history-filters-heading">Filters</h3>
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
              <p className="history-filter-count">Showing {filteredTickets.length} of {pianoTickets.length} requests</p>
              <p className="history-active-count">{openTickets.length} active · {pianoTickets.length - openTickets.length} completed or closed</p>
            </div>
            {(statusFilter !== 'all' || serviceTypeFilter !== 'all' || dateFrom || dateTo || completedFrom || completedThrough) && (
              <button type="button" className="clear-request-button" onClick={() => { setStatusFilter('all'); setServiceTypeFilter('all'); setDateFrom(''); setDateTo(''); setCompletedFrom(''); setCompletedThrough(''); }}>
                Clear filters
              </button>
            )}
          </section>
          )}

          {ticketsLoading ? (
            <p>Loading service request history…</p>
          ) : !pianoTickets.length ? (
            <p>No service requests have been recorded for this piano.</p>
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
                      expandAllWithoutPianoHeader
                      active={group.key === 'active'}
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

      {!pianoId && !selectedPianoId && !loading && !error && (
        <p>Select a piano above to see its active requests and complete history.</p>
      )}
      {(pianoId || externalPiano) && !loading && !selectedPiano && !error && (
        <p>This piano record could not be found. Return to Piano Records and select another piano.</p>
      )}
    </main>
  );
}
