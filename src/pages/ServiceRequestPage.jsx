import { useEffect, useMemo, useState } from 'react';
import { auth } from '../firebase';
import TicketForm from '../components/TicketForm';
import { getPianos, updatePiano } from '../services/pianos';
import {
  addTicketUpdate,
  createTickets,
  getTickets,
} from '../services/tickets';
import { getServiceRequestSettings } from '../services/settings';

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

function formatDateTime(value) {
  if (!value) return '—';
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function displayServiceType(ticket) {
  return ticket.serviceType === 'Other' && ticket.otherServiceType
    ? ticket.otherServiceType
    : ticket.serviceType || 'Service request';
}

export default function ServiceRequestPage({ pianoId = '' }) {
  const [pianos, setPianos] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [defaultDueDays, setDefaultDueDays] = useState(14);
  const [selectedPianoId, setSelectedPianoId] = useState(pianoId);
  const [showForm, setShowForm] = useState(false);
  const [editingPiano, setEditingPiano] = useState(false);
  const [pianoSaving, setPianoSaving] = useState(false);
  const [pianoForm, setPianoForm] = useState({ make: '', model: '', serialNumber: '', location: '' });

  useEffect(() => {
    setSelectedPianoId(pianoId);
    setShowForm(false);
    setError('');
    setSuccess('');
  }, [pianoId]);

  useEffect(() => {
    let cancelled = false;

    getPianos()
      .then((loadedPianos) => {
        if (!cancelled) setPianos(loadedPianos);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Unable to load piano records.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    getTickets()
      .then((loadedTickets) => {
        if (!cancelled) setTickets(loadedTickets);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Unable to load service request history.');
      })
      .finally(() => {
        if (!cancelled) setTicketsLoading(false);
      });

    getServiceRequestSettings()
      .then((settings) => {
        if (!cancelled && Number.isInteger(Number(settings.defaultDueDays)) && Number(settings.defaultDueDays) >= 0) {
          setDefaultDueDays(Number(settings.defaultDueDays));
        }
      })
      .catch(() => {
        // Keep the established 14-day default when settings are unavailable.
      });

    return () => { cancelled = true; };
  }, []);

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

  async function submitRequest(form, context) {
    const authenticatedUser = auth.currentUser;
    const submitterName = authenticatedUser?.displayName?.trim() || authenticatedUser?.email?.trim() || '';
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      if (context.existingTicket) {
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

        await createTickets({
          pianoId: form.pianoId,
          serviceTypes: context.generatedTypes.length ? context.generatedTypes : [form.serviceType],
          dueDate: form.dueDate || defaultDueDate,
          priority: form.priority,
          notes: form.notes.trim(),
          submitterName,
          requestConfirmationEmail: form.requestConfirmationEmail,
        });
      }

      const refreshedTickets = await getTickets();
      setTickets(refreshedTickets);
      setShowForm(false);
      setSuccess('Service request submitted successfully.');
      return true;
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit the service request.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="app">
      <header className="page-header">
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
              <button type="button" className="clear-request-button" onClick={editingPiano ? () => setEditingPiano(false) : startEditingPiano}>{editingPiano ? 'Cancel edit' : 'Edit piano record'}</button>
              <button type="button" className="submit-button" onClick={() => { setShowForm((visible) => !visible); setError(''); setSuccess(''); }} disabled={loading}>{showForm ? 'Cancel new request' : 'Submit a new request'}</button>
            </div>
          </div>
          {editingPiano && (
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
              defaultDueDays={defaultDueDays}
              error={error}
              saving={submitting}
              onSubmit={submitRequest}
              onPianoChange={setSelectedPianoId}
            />
          )}

          {pianoId && (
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
                  <div className="request-history-group-list">
                    {group.items.map((ticket) => (
                      <article className="request-card" key={ticket.id}>
                        <div className="request-section-header">
                          <div>
                            <h3>{displayServiceType(ticket)}</h3>
                            <p>Submitted {formatDate(ticket.createdAt)}</p>
                          </div>
                          <span className={`request-status-badge ${ticket.status === 'open' ? 'active' : 'cleared'}`}>
                            {ticket.status === 'open' ? 'Active' : ticket.status || 'Unknown'}
                          </span>
                        </div>
                        <dl className="request-history-details">
                          <div><dt>Due date</dt><dd>{formatDate(ticket.dueDate)}</dd></div>
                          <div><dt>Priority</dt><dd>{ticket.priority ?? '—'}</dd></div>
                          {ticket.clearedAt && <div><dt>Completed</dt><dd>{formatDate(ticket.clearedAt)}</dd></div>}
                        </dl>
                        <div className="request-history-entries">
                          <h4>Request entries</h4>
                          {[
                            { id: 'original', dueDate: ticket.dueDate, createdAt: ticket.createdAt, note: ticket.notes, submitterName: ticket.submitterName },
                            ...(ticket.updates || []).map((update) => ({
                              id: update.id,
                              dueDate: update.dueDate,
                              createdAt: update.createdAt,
                              note: update.note,
                              submitterName: update.submitterName,
                            })),
                          ].map((entry, index) => (
                            <div className="request-history-entry" key={entry.id}>
                              <strong>Request {index + 1}</strong>
                              <dl className="request-history-details">
                                <div><dt>Submitted</dt><dd>{formatDateTime(entry.createdAt)}</dd></div>
                                <div><dt>Due date</dt><dd>{formatDate(entry.dueDate)}</dd></div>
                                {entry.submitterName && <div><dt>Submitted by</dt><dd>{entry.submitterName}</dd></div>}
                              </dl>
                              <p>{entry.note || 'No notes provided.'}</p>
                            </div>
                          ))}
                        </div>
                        <div className="request-history-time-logs">
                          <h4>Time logged</h4>
                          {ticket.timeEntries?.length ? (
                            <>
                              <div className="request-history-time-list">
                                {ticket.timeEntries
                                  .slice()
                                  .sort((a, b) => {
                                    const time = (value) => {
                                      const parsed = typeof value?.toDate === 'function'
                                        ? value.toDate().getTime()
                                        : value ? new Date(value).getTime() : 0;
                                      return Number.isFinite(parsed) ? parsed : 0;
                                    };
                                    return time(b.workedAt) - time(a.workedAt);
                                  })
                                  .map((entry) => (
                                    <div className="request-history-time-entry" key={entry.id}>
                                      <div><span>Worked</span><strong>{formatDateTime(entry.workedAt)}</strong></div>
                                      <div><span>Hours</span><strong>{Number(entry.hours || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
                                      {entry.serviceNotes && <p>{entry.serviceNotes}</p>}
                                    </div>
                                  ))}
                              </div>
                              <p className="request-history-time-total">
                                Total: {ticket.timeEntries.reduce((sum, entry) => sum + Number(entry.hours || 0), 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} hours
                              </p>
                            </>
                          ) : <p className="request-history-time-empty">No time logged.</p>}
                        </div>
                      </article>
                    ))}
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
      {pianoId && !loading && !selectedPiano && !error && (
        <p>This piano record could not be found. Return to Piano Records and select another piano.</p>
      )}
    </main>
  );
}
