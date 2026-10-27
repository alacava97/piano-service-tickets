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

export default function RequestCardContent({ request, active, showOverview = false, technicians = [], onUpdate, updating = false }) {
  const [copiedEntryId, setCopiedEntryId] = useState('');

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
      dueDate: request.dueDate,
      createdAt: request.createdAt,
      note: request.notes,
      submitterName: request.submitterName,
    },
    ...(request.updates || []).map((update) => ({
      id: update.id,
      dueDate: update.dueDate,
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

  return (
    <div className="request-card-content">
      {showOverview && (
        <dl className="request-history-details">
          <div><dt>Due date</dt><dd>{formatDate(request.dueDate)}</dd></div>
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
            <p>{entry.note || 'No notes provided.'}</p>
            {onUpdate && (
              <div className="request-note-actions">
                <button
                  type="button"
                  className="clear-request-button"
                  disabled={updating}
                  onClick={async () => {
                    const nextNote = window.prompt('Edit this note:', entry.note || '');
                    if (nextNote === null || nextNote.trim() === (entry.note || '').trim()) return;
                    const saved = entry.id === 'original'
                      ? await onUpdate(request.id, { notes: nextNote.trim() })
                      : await onUpdate(request.id, {
                          updates: (request.updates || []).map((item) =>
                            item.id === entry.id ? { ...item, note: nextNote.trim() } : item
                          ),
                        });
                  }}
                >Edit note</button>
                <button
                  type="button"
                  className="clear-request-button"
                  disabled={updating}
                  onClick={async () => {
                    if (!window.confirm('Remove this note? This cannot be undone.')) return;
                    if (entry.id === 'original') {
                      await onUpdate(request.id, { notes: '' });
                    } else {
                      await onUpdate(request.id, {
                        updates: (request.updates || []).filter((item) => item.id !== entry.id),
                      });
                    }
                  }}
                >Remove note</button>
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
                    <div className="request-history-time-details-row">
                      <div className="request-history-time-details">
                        {technician?.name && <div><span>Technician</span><strong>{technician.name}</strong></div>}
                        <div><span>Worked</span><strong>{formatDateTime(entry.workedAt)}</strong></div>
                        <div className="request-history-time-hours">
                          <span>Hours</span>
                          <strong>{Number(entry.hours || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                        </div>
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
