import { useMemo, useState } from 'react';
import TicketForm from './TicketForm';
import TimeEntryForm from './TimeEntryForm';
import RequestCardContent from './RequestCardContent';

function formatRequestType(request) {
  return request.serviceType === 'Other' && request.otherServiceType
    ? request.otherServiceType
    : request.serviceType;
}

function formatDate(value) {
  if (!value) return '—';
  let date;

  if (typeof value === 'string') {
    const [year, month, day] = value.split('-').map(Number);
    if (year && month && day) date = new Date(year, month - 1, day);
  } else if (value?.toDate) {
    date = value.toDate();
  }

  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })
    : '—';
}

function getDefaultDueDate(dueDate, createdAt, defaultDueDays) {
  if (dueDate) return dueDate;
  const submitted = typeof createdAt?.toDate === 'function'
    ? createdAt.toDate()
    : createdAt instanceof Date
      ? createdAt
      : createdAt ? new Date(createdAt) : null;
  if (!submitted || Number.isNaN(submitted.getTime())) return '';
  const due = new Date(submitted.getFullYear(), submitted.getMonth(), submitted.getDate());
  due.setDate(due.getDate() + Math.max(0, Number(defaultDueDays) || 0));
  return [
    due.getFullYear(),
    String(due.getMonth() + 1).padStart(2, '0'),
    String(due.getDate()).padStart(2, '0'),
  ].join('-');
}

function RequestCard({
  request,
  defaultDueDays = 14,
  active,
  onExpandRequest,
  technicians,
  onClear,
  clearingId,
  actionStage,
  onUpdate,
  updatingId,
  onDelete,
  deletingId,
  onLogTime,
  loggingId,
  onReopen,
  editingRequestId,
  setEditingRequestId,
  clearingRequestId,
  setClearingRequestId,
  loggingRequestId,
  setLoggingRequestId,
  pianos,
  serviceTypeSettings = [],
}) {
  const hasLoggedTime = (request.timeEntries || []).some((entry) => Number(entry.hours) > 0);

  if (clearingRequestId === request.id) {
    return (
      <TimeEntryForm
        technicians={technicians}
        onSubmit={(entry) => onClear(request.id, entry)}
        onCancel={() => setClearingRequestId('')}
        saving={clearingId === request.id}
        submissionStage={actionStage?.ticketId === request.id ? actionStage.message : ''}
        submitLabel="Clear Request"
        allowClearWithoutEntry={hasLoggedTime}
      />
    );
  }

  if (loggingRequestId === request.id) {
    return (
      <TimeEntryForm
        technicians={technicians}
        onSubmit={(entry) => onLogTime(request.id, entry)}
        onCancel={() => setLoggingRequestId('')}
        saving={loggingId === request.id}
        submissionStage={actionStage?.ticketId === request.id ? actionStage.message : ''}
        submitLabel="Log Hours"
      />
    );
  }

  if (editingRequestId === request.id) {
    return (
      <TicketForm
        ticket={request}
        pianos={pianos}
        mode="edit"
        serviceTypeSettings={serviceTypeSettings}
        saving={updatingId === request.id}
        onSubmit={(form) => onUpdate(request.id, {
          pianoId: form.pianoId,
          serviceType: form.serviceType,
          isTuning: serviceTypeSettings.find((item) => item.name === form.serviceType)?.isTuning === true,
          serviceCategory: serviceTypeSettings.find((item) => item.name === form.serviceType)?.category || 'Other',
          otherServiceType: form.serviceType === 'Other' ? form.otherServiceType.trim() : '',
          dueDate: form.dueDate,
          priority: Number(form.priority),
          notes: form.notes.trim(),
          requestConfirmationEmail: form.requestConfirmationEmail,
        })}
        onCancel={() => setEditingRequestId('')}
      />
    );
  }

  return (
    <>
      <div className="active-request-card-main">
        <RequestCardContent
          request={request}
          active={active}
          technicians={technicians}
          onUpdate={onUpdate}
          updating={updatingId === request.id}
          defaultDueDays={defaultDueDays}
        />
      </div>

      <div className="request-card-actions">
        <details className="request-actions-menu">
          <summary aria-label="More request actions" title="More actions">
            <span aria-hidden="true">⋮</span>
          </summary>
          <div className="request-actions-menu-items" role="group" aria-label="Request actions">
            {active && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="request-actions-menu-item"
                  disabled={clearingId === request.id || loggingId === request.id}
                  onClick={(event) => { event.currentTarget.closest('details').open = false; setLoggingRequestId(request.id); }}
                >
                  Log Hours
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="request-actions-menu-item"
                  disabled={updatingId === request.id || clearingId === request.id || loggingId === request.id}
                  onClick={(event) => { event.currentTarget.closest('details').open = false; onExpandRequest?.(request.id); setClearingRequestId(request.id); }}
                >
                  Clear Request
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="request-actions-menu-item"
                  disabled={updatingId === request.id || clearingId === request.id || loggingId === request.id}
                  onClick={(event) => { event.currentTarget.closest('details').open = false; setEditingRequestId(request.id); }}
                >
                  Edit Request
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="request-actions-menu-item request-actions-menu-item--danger"
                  disabled={deletingId === request.id || clearingId === request.id || loggingId === request.id}
                  onClick={(event) => { event.currentTarget.closest('details').open = false; onDelete(request.id); }}
                >
                  {deletingId === request.id ? 'Deleting...' : 'Delete Request'}
                </button>
              </>
            )}
            {!active && (
              <button
                type="button"
                role="menuitem"
                className="request-actions-menu-item"
                disabled={updatingId === request.id}
                onClick={(event) => { event.currentTarget.closest('details').open = false; onReopen(request.id); }}
              >
                Reopen Request
              </button>
            )}
          </div>
        </details>
      </div>
    </>
  );
}

export default function RequestGroup({
  tickets,
  active,
  onClear,
  clearingId,
  actionStage,
  onUpdate,
  updatingId,
  onDelete,
  deletingId,
  technicians,
  onLogTime,
  loggingId,
  onReopen,
  pianos,
  expandAllWithoutPianoHeader = false,
  groupByPiano = true,
  mixedStatus = false,
  collapseRequests = false,
  serviceTypeSettings = [],
  defaultDueDays = 14,
  onExpandRequest,
}) {
  const [expandedPianoId, setExpandedPianoId] = useState('');
  const [editingRequestId, setEditingRequestId] = useState('');
  const [clearingRequestId, setClearingRequestId] = useState('');
  const [loggingRequestId, setLoggingRequestId] = useState('');
  const [expandedRequestIds, setExpandedRequestIds] = useState(() => new Set());

  const requestsByPiano = useMemo(() => {
    const groups = new Map();

    tickets.forEach((request) => {
      if (!groups.has(request.pianoId)) groups.set(request.pianoId, []);
      groups.get(request.pianoId).push(request);
    });

    const timestamp = (value) => {
      if (typeof value?.toDate === 'function') return value.toDate().getTime();
      const parsed = value ? new Date(value).getTime() : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    };

    groups.forEach((items) => items.sort((a, b) => {
      // In mixed lists, keep active requests first and order completed requests
      // by most recently completed. Completed-only lists use the same date order.
      if (mixedStatus) {
        const activeDifference = Number(b.status === 'open') - Number(a.status === 'open');
        if (activeDifference) return activeDifference;
      }
      if (mixedStatus ? a.status !== 'open' && b.status !== 'open' : !active) {
        return timestamp(b.clearedAt) - timestamp(a.clearedAt);
      }

      const dueDateA = String(a.effectiveDueDate || getDefaultDueDate(a.dueDate, a.createdAt, defaultDueDays) || '9999-12-31');
      const dueDateB = String(b.effectiveDueDate || getDefaultDueDate(b.dueDate, b.createdAt, defaultDueDays) || '9999-12-31');
      const dueDateDifference = dueDateA.localeCompare(dueDateB);
      if (dueDateDifference) return dueDateDifference;

      const priorityA = Number.isFinite(Number(a.priority)) ? Number(a.priority) : Number.POSITIVE_INFINITY;
      const priorityB = Number.isFinite(Number(b.priority)) ? Number(b.priority) : Number.POSITIVE_INFINITY;
      return priorityA - priorityB;
    }));

    return groups;
  }, [tickets, active, defaultDueDays]);

  const pianoRows = useMemo(() => (
    Array.from(requestsByPiano.entries())
      .map(([pianoId, pianoRequests]) => ({
        piano: pianoRequests.find((request) => request.piano)?.piano || null,
        pianoId,
        requests: pianoRequests,
      }))
      .sort((a, b) => {
        // Put pianos with the most requests first; use the piano reference as
        // a stable, natural-sort tie-breaker.
        const requestCountDifference = b.requests.length - a.requests.length;
        if (requestCountDifference) return requestCountDifference;
        return String(a.piano?.referenceId || a.pianoId)
          .localeCompare(String(b.piano?.referenceId || b.pianoId), undefined, {
            numeric: true,
            sensitivity: 'base',
          });
      })
  ), [requestsByPiano]);

  if (!groupByPiano) {
    return (
      <div className="active-request-list">
        {tickets.map((request) => {
          const expanded = expandedRequestIds.has(request.id);
          const piano = request.piano;
          const requestType = formatRequestType(request) || 'Service request';
          return (
            <article className={collapseRequests ? 'request-collapsible-card' : 'active-request-card'} key={request.id}>
              {collapseRequests && (
                <button
                  type="button"
                  className="request-collapsible-header"
                  aria-expanded={expanded}
                  onClick={() => {
                    const wasExpanded = expandedRequestIds.has(request.id);
                    setExpandedRequestIds((current) => {
                      const next = new Set(current);
                      if (next.has(request.id)) next.delete(request.id);
                      else next.add(request.id);
                      return next;
                    });
                    if (!wasExpanded) onExpandRequest?.(request.id);
                  }}
                >
                  <span className="request-collapsible-summary">
                    <span className="request-collapsible-piano">
                      <span>{[piano?.make, piano?.model].filter(Boolean).join(' ') || 'Unknown piano'}</span>
                      <span className="request-collapsible-serial">{piano?.serialNumber || '—'}</span>
                      {piano?.location && <span className="request-collapsible-location">{piano.location}</span>}
                    </span>
                    <span className="request-collapsible-service">{requestType}</span>
                    <span className="request-collapsible-due-date">
                      Due {formatDate(request.effectiveDueDate || getDefaultDueDate(request.dueDate, request.createdAt, defaultDueDays))}
                    </span>
                  </span>
                  <span className="request-collapsible-toggle">
                    {expanded ? 'Hide details' : 'View details'}
                    <span className="expand-indicator">{expanded ? '−' : '+'}</span>
                  </span>
                </button>
              )}
              {(!collapseRequests || expanded || editingRequestId === request.id || clearingRequestId === request.id || loggingRequestId === request.id) && (
                <div className={collapseRequests ? 'request-collapsible-content' : undefined}>
                  <RequestCard
                    request={request}
                    defaultDueDays={defaultDueDays}
                    onExpandRequest={onExpandRequest}
                    active={mixedStatus ? request.status === 'open' : active}
                    technicians={technicians}
                    onClear={onClear}
                    clearingId={clearingId}
                    actionStage={actionStage}
                    onUpdate={onUpdate}
                    updatingId={updatingId}
                    onDelete={onDelete}
                    deletingId={deletingId}
                    onLogTime={onLogTime}
                    loggingId={loggingId}
                    onReopen={onReopen}
                    pianos={pianos}
                    editingRequestId={editingRequestId}
                    setEditingRequestId={setEditingRequestId}
                    clearingRequestId={clearingRequestId}
                    setClearingRequestId={setClearingRequestId}
                    loggingRequestId={loggingRequestId}
                    setLoggingRequestId={setLoggingRequestId}
                  />
                </div>
              )}
            </article>
          );
        })}
      </div>
    );
  }

  if (!pianoRows.length) return null;

  return (
    <div className="active-request-list">
      {pianoRows.map(({ piano, pianoId, requests: pianoRequests }) => {
        const expanded = expandAllWithoutPianoHeader || expandedPianoId === pianoId;

        return (
          <section className="active-request-piano" key={pianoId}>
            {!expandAllWithoutPianoHeader && (
              <button
                type="button"
                className="active-request-piano-header"
                onClick={() => {
                  const nextExpanded = !expanded;
                  setExpandedPianoId(nextExpanded ? pianoId : '');
                  if (nextExpanded) pianoRequests.forEach((request) => onExpandRequest?.(request.id));
                }}
              >
                <span className="active-request-piano-info">
                  <strong>
                    {piano
                      ? [piano.make, piano.model].filter(Boolean).join(' ') || 'Piano record not found'
                      : 'Piano record not found'}
                    {piano?.serialNumber ? ` - ${piano.serialNumber}` : ''}
                  </strong>
                </span>
                <span className="active-request-piano-meta">
                  {pianoRequests.length} request{pianoRequests.length === 1 ? '' : 's'}
                  <span className="expand-indicator">{expanded ? '−' : '+'}</span>
                </span>
              </button>
            )}

            {expanded && (
              <div className="active-request-details">
                {pianoRequests.map((request) => (
                  <article className="active-request-card" key={request.id}>
                    <RequestCard
                      request={request}
                      defaultDueDays={defaultDueDays}
                      onExpandRequest={onExpandRequest}
                      active={active}
                      technicians={technicians}
                      onClear={onClear}
                      clearingId={clearingId}
                      actionStage={actionStage}
                      onUpdate={onUpdate}
                      updatingId={updatingId}
                      onDelete={onDelete}
                      deletingId={deletingId}
                      onLogTime={onLogTime}
                      loggingId={loggingId}
                      onReopen={onReopen}
                      pianos={pianos}
                      editingRequestId={editingRequestId}
                      setEditingRequestId={setEditingRequestId}
                      clearingRequestId={clearingRequestId}
                      setClearingRequestId={setClearingRequestId}
                      loggingRequestId={loggingRequestId}
                      setLoggingRequestId={setLoggingRequestId}
                    />
                  </article>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
