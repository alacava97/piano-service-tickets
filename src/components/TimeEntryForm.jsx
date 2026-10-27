import { useState } from 'react';
import { Timestamp } from 'firebase/firestore';

function getLocalDateTimeValue(date = new Date()) {
  // Build the value from local calendar fields rather than converting through UTC.
  // This avoids date shifts and inconsistent default rendering in iOS Safari.
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function TimeEntryForm({ onSubmit, onCancel, saving, technicians, submitLabel, submissionStage = '', allowClearWithoutEntry = false }) {
  const [hours, setHours] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [workedAt, setWorkedAt] = useState(getLocalDateTimeValue());
  const [serviceNotes, setServiceNotes] = useState('');
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();

    // Existing logged hours allow a request to be closed without creating another entry.
    if (!hours && allowClearWithoutEntry) {
      const saved = await onSubmit(null);
      if (saved) onCancel();
      return;
    }

    const parsedHours = Number(hours);
    if (!hours || !Number.isFinite(parsedHours) || parsedHours <= 0) {
      setError('Hours spent must be greater than 0.');
      return;
    }

    if (!technicianId) {
      setError('Please select the technician.');
      return;
    }

    if (!workedAt) {
      setError('Please enter when the work was completed.');
      return;
    }

    const saved = await onSubmit({
      hours: parsedHours,
      technicianId,
      workedAt: Timestamp.fromDate(new Date(workedAt)),
      serviceNotes: serviceNotes.trim(),
    });

    if (saved) onCancel();
  }

  return (
    <form className="clear-request-form" onSubmit={submit}>
      {allowClearWithoutEntry && (
        <p className="form-notice">Hours are already logged for this request. Leave Hours spent blank to close it without adding another work-log entry.</p>
      )}

      <div className="form-row">
        <div className="form-field">
          <label htmlFor={`hours-spent-${submitLabel}`}>Hours spent</label>
          <input
            id={`hours-spent-${submitLabel}`}
            type="number"
            min="0.25"
            step="0.25"
            value={hours}
            onChange={(event) => {
              setHours(event.target.value);
              setError('');
            }}
          />
        </div>

        <div className="form-field">
          <label htmlFor={`technician-${submitLabel}`}>Technician</label>
          <select
            id={`technician-${submitLabel}`}
            value={technicianId}
            onChange={(event) => {
              setTechnicianId(event.target.value);
              setError('');
            }}
          >
            <option value="">Select technician</option>
            {technicians.map((technician) => (
              <option key={technician.id} value={technician.id}>{technician.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-field">
        <label htmlFor={`worked-at-${submitLabel}`}>When</label>
        <input
          id={`worked-at-${submitLabel}`}
          type="datetime-local"
          value={workedAt}
          onChange={(event) => {
            setWorkedAt(event.target.value);
            setError('');
          }}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`service-notes-${submitLabel}`}>Service notes</label>
        <textarea
          id={`service-notes-${submitLabel}`}
          value={serviceNotes}
          onChange={(event) => {
            setServiceNotes(event.target.value);
            setError('');
          }}
          rows="4"
          placeholder="Enter notes about the service performed"
        />
      </div>

      {error && <p className="error">{error}</p>}

      {saving && (
        <p className="form-notice submission-progress" role="status" aria-live="polite">
          <span className="submission-progress-spinner" aria-hidden="true" />
          {submissionStage || 'Saving changes…'}
        </p>
      )}

      <div className="request-edit-actions">
        <button type="button" className="clear-request-button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="submit-button" disabled={saving}>
          {saving ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
