import { useState } from 'react';
import { serviceTypes } from '../constants/serviceTypes';
import PianoSearch from './PianoSearch';

export default function RequestEditForm({ request, pianos, onSave, onCancel, saving }) {
  const [form, setForm] = useState({
    pianoId: request.pianoId || '',
    serviceType: request.serviceType || '',
    otherServiceType: request.otherServiceType || '',
    dueDate: request.dueDate || '',
    priority: String(request.priority ?? 3),
    notes: request.notes || '',
    requestConfirmationEmail: request.requestConfirmationEmail !== false,
  });
  const [error, setError] = useState('');

  function updateField(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setError('');
  }

  async function submit(event) {
    event.preventDefault();

    if (!form.pianoId || !form.serviceType || !form.dueDate || !form.notes.trim()) {
      setError('Please complete the piano, service type, due date, and notes/description fields.');
      return;
    }

    if (form.serviceType === 'Other' && !form.otherServiceType.trim()) {
      setError('Please specify the service type.');
      return;
    }

    const saved = await onSave(request.id, {
      pianoId: form.pianoId,
      serviceType: form.serviceType,
      otherServiceType: form.serviceType === 'Other' ? form.otherServiceType.trim() : '',
      dueDate: form.dueDate,
      priority: Number(form.priority),
      notes: form.notes.trim(),
      requestConfirmationEmail: form.requestConfirmationEmail,
    });

    if (saved) onCancel();
  }

  return (
    <form className="request-edit-form" onSubmit={submit}>
      <div className="form-field">
        <label>Piano</label>
        <PianoSearch
          pianos={pianos}
          value={form.pianoId}
          onChange={(pianoId) => setForm((current) => ({ ...current, pianoId }))}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`edit-service-type-${request.id}`}>Service type</label>
        <select
          id={`edit-service-type-${request.id}`}
          name="serviceType"
          value={form.serviceType}
          onChange={updateField}
        >
          <option value="">Select a service type</option>
          {serviceTypes.map((type) => (
            <option key={type} value={type}>{type}</option>
          ))}
        </select>
      </div>

      {form.serviceType === 'Other' && (
        <div className="form-field">
          <label htmlFor={`edit-other-service-type-${request.id}`}>Other service type</label>
          <input
            id={`edit-other-service-type-${request.id}`}
            name="otherServiceType"
            value={form.otherServiceType}
            onChange={updateField}
          />
        </div>
      )}

      <div className="form-row">
        <div className="form-field">
          <label htmlFor={`edit-due-date-${request.id}`}>Due date</label>
          <input
            id={`edit-due-date-${request.id}`}
            name="dueDate"
            type="date"
            value={form.dueDate}
            onChange={updateField}
          />
        </div>
        <div className="form-field">
          <label htmlFor={`edit-priority-${request.id}`}>Priority (1–5)</label>
          <select
            id={`edit-priority-${request.id}`}
            name="priority"
            value={form.priority}
            onChange={updateField}
          >
            {[1, 2, 3, 4, 5].map((priority) => (
              <option key={priority} value={priority}>{priority}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-field">
        <label htmlFor={`edit-notes-${request.id}`}>Notes / description</label>
        <textarea
          id={`edit-notes-${request.id}`}
          name="notes"
          rows="5"
          value={form.notes}
          onChange={updateField}
        />
      </div>

      <label className="checkbox-field">
        <input
          name="requestConfirmationEmail"
          type="checkbox"
          checked={form.requestConfirmationEmail}
          onChange={updateField}
        />
        <span>Request confirmation email</span>
      </label>

      {error && <p className="error">{error}</p>}

      <div className="request-edit-actions">
        <button type="button" className="clear-request-button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="submit-button" disabled={saving}>
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </form>
  );
}
