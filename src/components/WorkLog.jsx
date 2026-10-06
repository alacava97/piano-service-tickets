export default function WorkLog({ timeEntries = [], technicians = [] }) {
  if (!timeEntries.length) {
    return (
      <div className="request-time-log">
        <strong>Time Logged</strong>
        <span className="request-time-log-empty">No time logged.</span>
      </div>
    );
  }

  const sortedEntries = timeEntries
    .slice()
    .sort((a, b) =>
      String(b.workedAt?.toDate ? b.workedAt.toDate().getTime() : 0)
      - String(a.workedAt?.toDate ? a.workedAt.toDate().getTime() : 0)
    );

  const totalHours = timeEntries.reduce(
    (sum, entry) => sum + Number(entry.hours || 0),
    0
  );

  return (
    <div className="request-time-log">
      <strong>Time Logged</strong>
      <div className="request-time-log-list">
        {sortedEntries.map((entry) => {
          const technician = technicians.find((item) => item.id === entry.technicianId);

          return (
            <div className="request-time-log-entry" key={entry.id}>
              <span>{technician?.name || 'Unknown technician'}</span>
              <span>
                {Number(entry.hours).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                {Number(entry.hours) === 1 ? ' hour' : ' hours'}
              </span>
              <span>
                {entry.workedAt?.toDate ? entry.workedAt.toDate().toLocaleString() : '—'}
              </span>
              {entry.serviceNotes && (
                <p className="request-time-log-notes">{entry.serviceNotes}</p>
              )}
            </div>
          );
        })}
        <div className="request-time-log-total">
          Total: {totalHours.toLocaleString(undefined, { maximumFractionDigits: 2 })} hours
        </div>
      </div>
    </div>
  );
}
