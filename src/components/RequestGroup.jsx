import { useMemo, useState } from 'react';
import TicketForm from './TicketForm';
import TimeEntryForm from './TimeEntryForm';
import WorkLog from './WorkLog';

function formatRequestType(request) {
  return request.serviceType === 'Other' && request.otherServiceType
    ? request.otherServiceType
    : request.serviceType;
}

function formatDate(value) {
  if (!value) return '—';
  if (typeof value === 'string') {
    const [year, month, day] = value.split('-').map(Number);
    if (year && month && day) {
      return new Date(year, month - 1, day).toLocaleDateString();
    }
  }
  return value?.toDate ? value.toDate().toLocaleDateString() : '—';
}

function RequestCard({
  request,
  active,
  technicians,
  onClear,
  clearingId,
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
}) {
  const hasLoggedTime = (request.timeEntries?.length || 0) > 0;

  if (clearingRequestId === request.id && !hasLoggedTime) {
    return (
      <TimeEntryForm
        technicians={technicians}
        onSubmit={(entry) => onClear(request.id, entry)}
        onCancel={() => setClearingRequestId('')}
        saving={clearingId === request.id}
        submitLabel="Clear Request"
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
        saving={updatingId === request.id}
        onSubmit={(form) => onUpdate(request.id, {
          pianoId: form.pianoId,
          serviceType: form.serviceType,
          otherServiceType: form.serviceType === 'Other' ? form.otherServiceType.trim() : '',
          dueDate: form.dueDate,
          priority: Number(form.priority),
          notes: form.notes.trim(),
          submitterName: form.submitterName.trim(),
          requestConfirmationEmail: form.requestConfirmationEmail,
        })}
        onCancel={() => setEditingRequestId('')}
      />
    );
  }

  const requestCount = 1 + (request.updates?.length || 0);

  return (
    <>
      <div className="active-request-card-main">
        <div className="active-request-card-heading">
          <strong>{formatRequestType(request)}</strong>
          <span className="priority-label">Priority {request.priority ?? '—'}</span>
        </div>

        <div className="request-details">
          <div className="request-detail">
            {requestCount > 1 && <strong>Request 1</strong>}
            <dl className="request-summary">
              <div><dt>Due</dt><dd>{formatDate(request.dueDate)}</dd></div>
              <div><dt>Submitted</dt><dd>{formatDate(request.createdAt)}</dd></div>
              {request.submitterName && <div><dt>Submitted by</dt><dd>{request.submitterName}</dd></div>}
              <div><dt>Notes</dt><dd>{request.notes || 'No notes provided.'}</dd></div>
            </dl>
          </div>

          {request.updates?.map((update, index) => (
            <div className="request-detail" key={update.id}>
              <strong>Request {index + 2}</strong>
              <dl className="request-summary">
                <div><dt>Due</dt><dd>{formatDate(update.dueDate)}</dd></div>
                <div><dt>Submitted</dt><dd>{formatDate(update.createdAt)}</dd></div>
                {update.submitterName && <div><dt>Submitted by</dt><dd>{update.submitterName}</dd></div>}
                <div><dt>Notes</dt><dd>{update.note || 'No notes provided.'}</dd></div>
              </dl>
            </div>
          ))}

          {!active && (
            <dl className="request-summary request-meta-summary">
              <div><dt>Cleared</dt><dd>{formatDate(request.clearedAt)}</dd></div>
            </dl>
          )}
        </div>

        <WorkLog timeEntries={request.timeEntries} technicians={technicians} />
      </div>

      <div className="request-card-actions">
        {active && (
          <>
            <button
              type="button"
              className="clear-request-button"
              disabled={deletingId === request.id || clearingId === request.id || loggingId === request.id}
              onClick={() => onDelete(request.id)}
            >
              {deletingId === request.id ? 'Deleting...' : 'Delete Request'}
            </button>
            <button
              type="button"
              className="clear-request-button"
              disabled={updatingId === request.id || clearingId === request.id || loggingId === request.id}
              onClick={() => setEditingRequestId(request.id)}
            >
              Edit Request
            </button>
            <button
              type="button"
              className="clear-request-button"
              disabled={updatingId === request.id || clearingId === request.id || loggingId === request.id}
              onClick={() => {
                if (hasLoggedTime) {
                  onClear(request.id);
                } else {
                  setClearingRequestId(request.id);
                }
              }}
            >
              Clear Request
            </button>
          </>
        )}

        {active ? (
          <button
            type="button"
            className="clear-request-button"
            disabled={clearingId === request.id || loggingId === request.id}
            onClick={() => setLoggingRequestId(request.id)}
          >
            Log Hours
          </button>
        ) : (
          <button
            type="button"
            className="clear-request-button"
            disabled={updatingId === request.id}
            onClick={() => onReopen(request.id)}
          >
            Reopen Request
          </button>
        )}
      </div>
    </>
  );
}

export default function RequestGroup({
  tickets,
  active,
  onClear,
  clearingId,
  onUpdate,
  updatingId,
  onDelete,
  deletingId,
  technicians,
  onLogTime,
  loggingId,
  onReopen,
  pianos,
}) {
  const [expandedPianoId, setExpandedPianoId] = useState('');
  const [editingRequestId, setEditingRequestId] = useState('');
  const [clearingRequestId, setClearingRequestId] = useState('');
  const [loggingRequestId, setLoggingRequestId] = useState('');

  const requestsByPiano = useMemo(() => {
    const groups = new Map();

    tickets.forEach((request) => {
      if (!groups.has(request.pianoId)) groups.set(request.pianoId, []);
      groups.get(request.pianoId).push(request);
    });

    groups.forEach((items) => items.sort((a, b) => {
      const dueDateA = String(a.dueDate || '9999-12-31');
      const dueDateB = String(b.dueDate || '9999-12-31');
      const dueDateDifference = dueDateA.localeCompare(dueDateB);
      if (dueDateDifference) return dueDateDifference;

      const priorityA = Number.isFinite(Number(a.priority)) ? Number(a.priority) : Number.POSITIVE_INFINITY;
      const priorityB = Number.isFinite(Number(b.priority)) ? Number(b.priority) : Number.POSITIVE_INFINITY;
      return priorityA - priorityB;
    }));

    return groups;
  }, [tickets, active]);

  const pianoRows = useMemo(() => (
    Array.from(requestsByPiano.entries())
      .map(([pianoId, pianoRequests]) => ({
        piano: pianoRequests.find((request) => request.piano)?.piano || null,
        pianoId,
        requests: pianoRequests,
      }))
      .sort((a, b) =>
        String(a.piano?.referenceId || a.pianoId)
          .localeCompare(String(b.piano?.referenceId || b.pianoId))
      )
  ), [requestsByPiano]);

  if (!pianoRows.length) return null;

  return (
    <div className="active-request-list">
      {pianoRows.map(({ piano, pianoId, requests: pianoRequests }) => {
        const expanded = expandedPianoId === pianoId;

        return (
          <section className="active-request-piano" key={pianoId}>
            <button
              type="button"
              className="active-request-piano-header"
              onClick={() => setExpandedPianoId(expanded ? '' : pianoId)}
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

            {expanded && (
              <div className="active-request-details">
                {pianoRequests.map((request) => (
                  <article className="active-request-card" key={request.id}>
                    <RequestCard
                      request={request}
                      active={active}
                      technicians={technicians}
                      onClear={onClear}
                      clearingId={clearingId}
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
