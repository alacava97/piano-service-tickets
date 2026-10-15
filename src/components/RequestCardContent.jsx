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

function formatSubmittedDate(value) {
  if (!value) return '—';
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

export default function RequestCardContent({ request, active, showOverview = false, technicians = [] }) {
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
                    {technician?.name && <div><span>Technician</span><strong>{technician.name}</strong></div>}
                    <div><span>Worked</span><strong>{formatDateTime(entry.workedAt)}</strong></div>
                    <div><span>Hours</span><strong>{Number(entry.hours || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
                    {entry.serviceNotes && <p>{entry.serviceNotes}</p>}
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
