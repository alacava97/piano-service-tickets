import { useEffect, useMemo, useState } from 'react';
import PianoSearch from './PianoSearch';

const emptyForm = {
  pianoId: '',
  serviceType: '',
  otherServiceType: '',
  dueDate: '',
  priority: '5',
  notes: '',
  requestConfirmationEmail: true,
};

export default function TicketForm({
  ticket,
  initialPianoId = '',
  pianoLocked = false,
  pianos,
  loading = false,
  mode = 'edit',
  existingTickets = [],
  defaultDueDays = 14,
  error = '',
  notice = '',
  success = '',
  saving = false,
  submissionStage = '',
  onSubmit,
  onCancel,
  onPianoChange,
  serviceTypeSettings = [],
}) {
  const [form, setForm] = useState(() => ({
    ...emptyForm,
    pianoId: initialPianoId,
    ...(ticket
      ? {
          pianoId: ticket.pianoId || '',
          serviceType: ticket.serviceType || '',
          otherServiceType: ticket.otherServiceType || '',
          dueDate: ticket.dueDate || '',
          priority: String(ticket.priority ?? 5),
          notes: ticket.notes || '',
          requestConfirmationEmail: ticket.requestConfirmationEmail !== false,
        }
      : {}),
  }));
  const [localError, setLocalError] = useState('');
  const [serviceTypeQuery, setServiceTypeQuery] = useState('');
  const [serviceTypeDropdownOpen, setServiceTypeDropdownOpen] = useState(false);

  useEffect(() => {
    if (!serviceTypeDropdownOpen) return;

    function closeServiceTypeDropdown(event) {
      if (!event.target.closest('.service-type-search')) setServiceTypeDropdownOpen(false);
    }

    document.addEventListener('mousedown', closeServiceTypeDropdown);
    return () => document.removeEventListener('mousedown', closeServiceTypeDropdown);
  }, [serviceTypeDropdownOpen]);

  useEffect(() => {
    if (!ticket) return;
    setForm({
      ...emptyForm,
      pianoId: ticket.pianoId || '',
      serviceType: ticket.serviceType || '',
      otherServiceType: ticket.otherServiceType || '',
      dueDate: ticket.dueDate || '',
      priority: String(ticket.priority ?? 5),
      notes: ticket.notes || '',
      requestConfirmationEmail: ticket.requestConfirmationEmail !== false,
    });
  }, [ticket]);

  const selectedServiceType = serviceTypeSettings.find((item) => item.name === form.serviceType);
  const triggerMultiple = mode === 'create' && Boolean(selectedServiceType?.triggerMultiple);
  const generatedTypes = triggerMultiple ? (selectedServiceType?.triggers || []) : [];
  const availableServiceTypes = serviceTypeSettings.length
    ? serviceTypeSettings.map((item) => item.name)
    : ['Tuning', 'Regulation', 'Voicing', 'Repair', 'Newly Unboxed', 'Newly Received', 'Sold Piano', 'C&A Rental', 'Event Prep', 'Selection Prep', 'Case Repair', 'Case Cleaning', 'Initial Tuning', 'Initial Prep', 'Initial Case Prep', 'Sold Tuning', 'Sold Prep', 'Sold Case Prep', 'Other'];

  const filteredServiceTypes = useMemo(() => {
    const query = serviceTypeQuery.trim().toLowerCase();
    return availableServiceTypes.filter((type) => type.toLowerCase().includes(query));
  }, [availableServiceTypes.join('\\n'), serviceTypeQuery]);

  const existingTicket = mode === 'create' && selectedServiceType?.isTuning
    ? existingTickets.find(
        (item) =>
          item.status === 'open' &&
          item.pianoId === form.pianoId &&
          item.serviceType === form.serviceType
      )
    : null;

  const existingGeneratedTicket = mode === 'create' && triggerMultiple && generatedTypes.length > 0
    ? existingTickets.find(
        (item) =>
          item.status === 'open' &&
          item.pianoId === form.pianoId &&
          generatedTypes.includes(item.serviceType)
      )
    : null;

  const hasExistingRequest = Boolean(existingTicket || existingGeneratedTicket);
  const displayError = localError || error;

  function updateField(event) {
    const { name, value, type, checked } = event.target;
    const nextForm = {
      ...form,
      [name]: type === 'checkbox' ? checked : value,
    };

    setForm(nextForm);
    setLocalError('');
    onPianoChange?.(nextForm.pianoId);
  }

  function handlePianoChange(pianoId) {
    const nextForm = { ...form, pianoId };
    setForm(nextForm);
    setLocalError('');
    onPianoChange?.(pianoId);
  }

  async function submit(event) {
    event.preventDefault();
    setLocalError('');

    if (!form.pianoId || !form.serviceType) {
      setLocalError('Please select a piano and service type.');
      return;
    }

    if (mode === 'create' && triggerMultiple && generatedTypes.length === 0) {
      setLocalError('Select at least one request type in Settings, or turn off Trigger multiple.');
      return;
    }

    if (mode === 'create' && hasExistingRequest) {
      if (!form.dueDate && !form.notes.trim()) {
        setLocalError('Please provide an additional due date, a note, or both.');
        return;
      }

    }

    if (form.serviceType === 'Other' && !form.otherServiceType.trim()) {
      setLocalError('Please specify the service type.');
      return;
    }

    const saved = await onSubmit(form, {
      existingTicket,
      existingGeneratedTicket,
      hasExistingRequest,
      generatedTypes,
      triggerMultiple,
      existingGeneratedTickets: existingTickets.filter(
        (item) => item.status === 'open' && item.pianoId === form.pianoId && generatedTypes.includes(item.serviceType)
      ),
      defaultDueDays,
    });

    if (saved && mode === 'create') {
      setForm({ ...emptyForm, pianoId: initialPianoId });
      onPianoChange?.(initialPianoId);
    } else if (saved && mode === 'edit') {
      onCancel?.();
    }
  }

  const formClass = mode === 'create'
    ? 'service-request-form'
    : 'request-edit-form';

  return (
    <form className={formClass} onSubmit={submit}>
      <div className="form-field">
        <label>Piano</label>
        {loading ? (
          <p>Loading pianos...</p>
        ) : pianoLocked ? (
          <p>{(() => {
            const piano = pianos.find((item) => item.id === form.pianoId);
            return piano
              ? [[piano.make, piano.model].filter(Boolean).join(' '), piano.serialNumber ? `S/N ${piano.serialNumber}` : '', piano.location].filter(Boolean).join(' · ')
              : 'Selected piano';
          })()}</p>
        ) : (
          <PianoSearch
            pianos={pianos}
            value={form.pianoId}
            onChange={handlePianoChange}
            showRemove={mode !== 'edit'}
          />
        )}
      </div>

      <div className="form-field">
        <label htmlFor={`${mode}-service-type`}>Service type</label>
        {mode === 'create' ? (
          <div className="piano-search service-type-search">
            <input
              id={`${mode}-service-type`}
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={serviceTypeDropdownOpen}
              aria-controls={`${mode}-service-type-options`}
              value={serviceTypeDropdownOpen ? serviceTypeQuery : form.serviceType}
              placeholder="Type to search service types"
              autoComplete="off"
              onFocus={() => {
                setServiceTypeQuery('');
                setServiceTypeDropdownOpen(true);
              }}
              onChange={(event) => {
                setServiceTypeQuery(event.target.value);
                setServiceTypeDropdownOpen(true);
                if (form.serviceType) setForm((current) => ({ ...current, serviceType: '' }));
                setLocalError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setServiceTypeDropdownOpen(false);
                if (event.key === 'Enter' && serviceTypeDropdownOpen && filteredServiceTypes.length) {
                  event.preventDefault();
                  const match = filteredServiceTypes[0];
                  setForm((current) => ({ ...current, serviceType: match, otherServiceType: match === 'Other' ? current.otherServiceType : '' }));
                  setServiceTypeQuery('');
                  setServiceTypeDropdownOpen(false);
                  setLocalError('');
                }
              }}
            />
            {serviceTypeDropdownOpen && (
              <div className="piano-search-results" id={`${mode}-service-type-options`} role="listbox">
                {filteredServiceTypes.length ? filteredServiceTypes.map((type) => (
                  <button
                    type="button"
                    className="piano-search-option"
                    role="option"
                    aria-selected={form.serviceType === type}
                    key={type}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setForm((current) => ({ ...current, serviceType: type, otherServiceType: type === 'Other' ? current.otherServiceType : '' }));
                      setServiceTypeQuery('');
                      setServiceTypeDropdownOpen(false);
                      setLocalError('');
                    }}
                  >
                    <strong>{type}</strong>
                  </button>
                )) : <div className="piano-search-empty">No service types found.</div>}
              </div>
            )}
          </div>
        ) : (
          <select
            id={`${mode}-service-type`}
            name="serviceType"
            value={form.serviceType}
            onChange={updateField}
          >
            <option value="">Select a service type</option>
            {availableServiceTypes.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        )}
      </div>

      {form.serviceType === 'Other' && (
        <div className="form-field">
          <label htmlFor={`${mode}-other-service-type`}>Other service type</label>
          <input
            id={`${mode}-other-service-type`}
            name="otherServiceType"
            value={form.otherServiceType}
            onChange={updateField}
            placeholder={mode === 'create' ? 'Enter service type' : undefined}
          />
        </div>
      )}

      <div className="form-row">
        <div className="form-field">
          <label htmlFor={`${mode}-due-date`}>
            {mode === 'create' && hasExistingRequest ? 'Additional due date' : 'Due date'}
          </label>
          <input
            id={`${mode}-due-date`}
            name="dueDate"
            type="date"
            value={form.dueDate}
            onChange={updateField}
          />
        </div>
        <div className="form-field">
          <label htmlFor={`${mode}-priority`}>Priority (1–5)</label>
          <select
            id={`${mode}-priority`}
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
        <label htmlFor={`${mode}-notes`}>
          {mode === 'create' && hasExistingRequest ? 'Additional note' : 'Notes / description'}
        </label>
        <textarea
          id={`${mode}-notes`}
          name="notes"
          rows={mode === 'create' ? '6' : '5'}
          value={form.notes}
          onChange={updateField}
          placeholder={
            mode === 'create' && hasExistingRequest
              ? 'Add information to the existing service request.'
              : undefined
          }
        />
      </div>

      {(mode === 'create' && !hasExistingRequest) || mode === 'edit' ? (
        <label className="checkbox-field">
          <input
            name="requestConfirmationEmail"
            type="checkbox"
            checked={form.requestConfirmationEmail}
            onChange={updateField}
          />
          <span>Request confirmation email</span>
        </label>
      ) : null}

      {mode === 'create' && hasExistingRequest && !existingGeneratedTicket && !triggerMultiple && !success && (
        <p className="form-notice">
          An active {form.serviceType.toLowerCase()} request already exists for this piano.
          You can add a note or additional due date without changing the existing request.
        </p>
      )}

      {displayError && <p className="error">{displayError}</p>}
      {success && <p className="success">{success}</p>}

      {mode === 'edit' ? (
        <div className="request-edit-actions">
          <button type="button" className="clear-request-button" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="submit-button" disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      ) : (
        <>
        {saving && (
          <p className="form-notice submission-progress" role="status" aria-live="polite">
            <span className="submission-progress-spinner" aria-hidden="true" />
            {submissionStage || 'Submitting your service request…'}
          </p>
        )}
        <button className="submit-button" type="submit" disabled={saving || loading}>
          {saving
            ? 'Submitting...'
            : triggerMultiple
            ? 'Create Selected Requests'
            : hasExistingRequest
              ? 'Add to Existing Request'
              : 'Submit Service Request'}
        </button>
        </>
      )}
    </form>
  );
}
