import { useState } from 'react';

function formatDate(value) {
  if (!value) return '—';
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(value + 'T00:00:00')
        : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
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

function toDate(value) {
  if (!value) return null;
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function spreadsheetCell(value) {
  return String(value ?? '').replace(/[\t\r\n]/g, ' ');
}

function formatSubmittedDate(value) {
  if (!value) return '—';
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

function formatDateInput(value) {
  if (!value) return '';
  // Date inputs require YYYY-MM-DD; Firestore timestamps and ISO strings
  // need to be normalized before being assigned to the input value.
  if (typeof value === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return value;
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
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

export default function RequestCardContent({ request, active, showOverview = false, technicians = [], onUpdate, updating = false, defaultDueDays = 14 }) {
  const [copiedEntryId, setCopiedEntryId] = useState('');
  const [editingNoteId, setEditingNoteId] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [dueDateDraft, setDueDateDraft] = useState('');
  const [removingNoteId, setRemovingNoteId] = useState('');

  async function copyTimesheetEntry(entry) {
    const date = toDate(entry.workedAt);
    const piano = request.piano || {};
    const dateText = date
      ? String(date.getMonth() + 1).padStart(2, '0') + '/' + String(date.getDate()).padStart(2, '0')
      : '';
    const modelSerial = [piano.model, piano.serialNumber || piano.serial]
      .map((part) => String(part ?? '').trim())
      .filter(Boolean)
      .join(' ');
    const row = [dateText, piano.location || '', modelSerial]
      .map(spreadsheetCell)
      .join('\t');

    try {
      await navigator.clipboard.writeText(row);
      setCopiedEntryId(entry.id);
      window.setTimeout(() => setCopiedEntryId((current) => current === entry.id ? '' : current), 1600);
    } catch {
      setCopiedEntryId('');
    }
  }

  const entries = [
    {
      id: 'original',
      dueDate: getDefaultDueDate(request.dueDate, request.createdAt, defaultDueDays),
      createdAt: request.createdAt,
      note: request.notes,
      submitterName: request.submitterName,
    },
    ...(request.updates || []).map((update) => ({
      id: update.id,
      dueDate: getDefaultDueDate(update.dueDate, update.createdAt, defaultDueDays),
      createdAt: update.createdAt,
      note: update.note,
      submitterName: update.submitterName,
    })),
  ];

  const timeEntries = (request.timeEntries || []).slice().sort((a, b) => {
    const timestamp = (value) => {
      const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value || 0);
      return Number.isNaN(date.getTime()) ? 0 : date.getTime();
    };
    return timestamp(b.workedAt) - timestamp(a.workedAt);
  });
  const totalHours = timeEntries.reduce((sum, entry) => sum + Number(entry.hours || 0), 0);

  const requestType = request.serviceType === 'Other' && request.otherServiceType
    ? request.otherServiceType
    : request.serviceType || 'Service request';

  return (
    <div className="request-card-content">
      <dl className="request-summary request-meta-summary">
        <div><dt>Request type</dt><dd>{requestType}</dd></div>
      </dl>
      {showOverview && (
        <dl className="request-history-details">
          <div><dt>Due date</dt><dd>{formatDate(getDefaultDueDate(request.dueDate, request.createdAt, defaultDueDays))}</dd></div>
          <div><dt>Priority</dt><dd>{request.priority ?? '—'}</dd></div>
          {request.clearedAt && <div><dt>Completed</dt><dd>{formatDate(request.clearedAt)}</dd></div>}
        </dl>
      )}
      {!active && request.clearedAt && !showOverview && (
        <dl className="request-summary request-meta-summary">
          <div><dt>Cleared</dt><dd>{formatDate(request.clearedAt)}</dd></div>
        </dl>
      )}

      <div className="request-history-entries">
        <h4>Request entries</h4>
        {entries.map((entry, index) => (
          <div className="request-history-entry" key={entry.id}>
            <strong>Request {index + 1}</strong>
            <dl className="request-history-details">
              <div><dt>Submitted</dt><dd>{formatSubmittedDate(entry.createdAt)}</dd></div>
              <div><dt>Due date</dt><dd>{formatDate(entry.dueDate)}</dd></div>
              {entry.submitterName && <div><dt>Submitted by</dt><dd>{entry.submitterName}</dd></div>}
            </dl>
            {editingNoteId === entry.id ? (
              <form
                className="request-note-edit-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const nextNote = noteDraft.trim();
                  const nextDueDate = dueDateDraft;
                  const noteChanged = nextNote !== (entry.note || '').trim();
                  const dueDateChanged = nextDueDate !== formatDateInput(entry.dueDate);
                  if (noteChanged || dueDateChanged) {
                    let saved;
                    if (entry.id === 'original') {
                      saved = await onUpdate(request.id, {
                        ...(noteChanged ? { notes: nextNote } : {}),
                        ...(dueDateChanged ? { dueDate: nextDueDate } : {}),
                      });
                    } else {
                      saved = await onUpdate(request.id, {
                        updates: (request.updates || []).map((item) =>
                          item.id === entry.id ? {
                            ...item,
                            ...(noteChanged ? { note: nextNote } : {}),
                            ...(dueDateChanged ? { dueDate: nextDueDate } : {}),
                          } : item
                        ),
                      });
                    }
                    if (saved === false) return;
                  }
                  setEditingNoteId('');
                  setNoteDraft('');
                  setDueDateDraft('');
                }}
              >
                <label htmlFor={'request-due-date-' + request.id + '-' + entry.id}>Due date</label>
                <input
                  id={'request-due-date-' + request.id + '-' + entry.id}
                  type="date"
                  value={dueDateDraft}
                  onChange={(event) => setDueDateDraft(event.target.value)}
                  disabled={updating}
                />
                <label htmlFor={'request-note-' + request.id + '-' + entry.id}>Notes</label>
                <textarea
                  id={'request-note-' + request.id + '-' + entry.id}
                  value={noteDraft}
                  onChange={(event) => setNoteDraft(event.target.value)}
                  rows={3}
                  autoFocus
                  disabled={updating}
                />
                <div className="request-note-actions">
                  <button type="submit" className="submit-button" disabled={updating}>
                    {updating ? 'Saving…' : 'Save note'}
                  </button>
                  <button type="button" className="clear-request-button" disabled={updating}
                    onClick={() => { setEditingNoteId(''); setNoteDraft(''); setDueDateDraft(''); }}>Cancel</button>
                </div>
              </form>
            ) : <p>{entry.note || 'No notes provided.'}</p>}
            {onUpdate && (
              <div className="request-note-actions request-entry-actions">
                {removingNoteId === entry.id ? (
                  <>
                    <span className="request-note-remove-confirm">Remove this entry?</span>
                    <button type="button" className="clear-request-button" disabled={updating}
                      onClick={async () => {
                        if (entry.id === 'original') {
                          await onUpdate(request.id, { notes: '' });
                        } else {
                          await onUpdate(request.id, {
                            updates: (request.updates || []).filter((item) => item.id !== entry.id),
                          });
                        }
                        setRemovingNoteId('');
                      }}>Yes, remove</button>
                    <button type="button" className="clear-request-button" disabled={updating}
                      onClick={() => setRemovingNoteId('')}>Cancel</button>
                  </>
                ) : (
                  <details className="request-actions-menu request-entry-actions-menu">
                    <summary aria-label="More entry actions" title="More actions">
                      <span aria-hidden="true">⋮</span>
                    </summary>
                    <div className="request-actions-menu-items" role="group" aria-label="Entry actions">
                      <button type="button" role="menuitem" className="request-actions-menu-item"
                        disabled={updating || editingNoteId !== ''}
                        onClick={(event) => {
                          event.currentTarget.closest('details').open = false;
                          setEditingNoteId(entry.id);
                          setNoteDraft(entry.note || '');
                          setDueDateDraft(formatDateInput(entry.dueDate));
                          setRemovingNoteId('');
                        }}>Edit entry</button>
                      <button type="button" role="menuitem" className="request-actions-menu-item request-actions-menu-item--danger"
                        disabled={updating || editingNoteId !== ''}
                        onClick={(event) => {
                          event.currentTarget.closest('details').open = false;
                          setRemovingNoteId(entry.id);
                        }}>Remove entry</button>
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="request-history-time-logs">
        <h4>Time logged</h4>
        {timeEntries.length ? (
          <>
            <div className="request-history-time-list">
              {timeEntries.map((entry) => {
                const technician = technicians.find((item) => item.id === entry.technicianId);
                return (
                  <div className="request-history-time-entry" key={entry.id}>
                    <button
                        type="button"
                        className="copy-timesheet-button"
                        title={copiedEntryId === entry.id ? 'Copied' : 'Copy timesheet entry'}
                        aria-label={copiedEntryId === entry.id ? 'Timesheet entry copied' : 'Copy timesheet entry'}
                        onClick={() => copyTimesheetEntry(entry)}
                      >
                        {copiedEntryId === entry.id ? (
                          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="m5 12 4 4L19 6" />
                          </svg>
                        ) : (
                          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="8" y="8" width="12" height="13" rx="2" />
                            <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h3" />
                          </svg>
                        )}
                      </button>
                    <div className="request-history-time-details-row">
                      <div className="request-history-time-details">
                        {technician?.name && <div><span>Technician</span><strong>{technician.name}</strong></div>}
                        <div><span>Worked</span><strong>{formatDateTime(entry.workedAt)}</strong></div>
                        <div className="request-history-time-hours">
                          <span>Hours</span>
                          <strong>{Number(entry.hours || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                        </div>

                      </div>

                    </div>
                    {entry.serviceNotes && (
                      <div className="request-history-time-notes">
                        <span>Service notes</span>
                        <p>{entry.serviceNotes}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="request-history-time-total">
              Total: {totalHours.toLocaleString(undefined, { maximumFractionDigits: 2 })} hours
            </p>
          </>
        ) : <p className="request-history-time-empty">No time logged.</p>}
      </div>
    </div>
  );
}
