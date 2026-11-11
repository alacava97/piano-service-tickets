import { useEffect, useState } from 'react';
import { createTechnician, deactivateTechnician, getActiveTechnicians, getInactiveTechnicians, reactivateTechnician, updateTechnician } from '../services/technicians';

export default function TechniciansPage() {
  const [technicians, setTechnicians] = useState([]);
  const [inactiveTechnicians, setInactiveTechnicians] = useState([]);
  const [showInactive, setShowInactive] = useState(false);
  const [loadingInactive, setLoadingInactive] = useState(false);
  const [reactivatingId, setReactivatingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', receiveRequestEmails: false });
  const [editingId, setEditingId] = useState('');
  const [editForm, setEditForm] = useState({ name: '', email: '', receiveRequestEmails: false });
  const [submitting, setSubmitting] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    getActiveTechnicians()
      .then(setTechnicians)
      .catch((requestError) => setError(requestError.message || 'Unable to load technicians.'))
      .finally(() => setLoading(false));
  }, []);

  async function toggleInactiveTechnicians() {
    const shouldShow = !showInactive;
    setShowInactive(shouldShow);
    if (!shouldShow) return;

    setLoadingInactive(true);
    setError('');
    try {
      setInactiveTechnicians(await getInactiveTechnicians());
    } catch (requestError) {
      setError(requestError.message || 'Unable to load inactive technicians.');
    } finally {
      setLoadingInactive(false);
    }
  }

  async function handleReactivateTechnician(technician) {
    setError('');
    setReactivatingId(technician.id);
    try {
      await reactivateTechnician(technician.id);
      setInactiveTechnicians((current) => current.filter((item) => item.id !== technician.id));
      setTechnicians((current) => [...current, { ...technician, active: true }]
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))));
    } catch (requestError) {
      setError(requestError.message || 'Unable to reactivate the technician.');
    } finally {
      setReactivatingId('');
    }
  }

  function updateTechnicianField(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setError('');
  }

  function updateEditField(event) {
    const { name, value, type, checked } = event.target;
    setEditForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setError('');
  }

  async function addTechnician(event) {
    event.preventDefault();
    setError('');
    const name = form.name.trim();
    const email = form.email.trim();
    if (!name || !email) {
      setError('Please enter the technician name and email.');
      return;
    }

    setSubmitting(true);
    try {
      const technician = await createTechnician(name, email, form.receiveRequestEmails);
      setTechnicians((current) =>
        [...current, technician].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      );
      setForm({ name: '', email: '', receiveRequestEmails: false });
    } catch (requestError) {
      setError(requestError.message || 'Unable to add the technician.');
    } finally {
      setSubmitting(false);
    }
  }

  function startEditing(technician) {
    setError('');
    setEditingId(technician.id);
    setEditForm({
      name: technician.name || '',
      email: technician.email || '',
      receiveRequestEmails: technician.receiveRequestEmails === true,
    });
  }

  async function saveTechnician(event, technician) {
    event.preventDefault();
    setError('');
    const name = editForm.name.trim();
    const email = editForm.email.trim();
    if (!name || !email) {
      setError('Please enter the technician name and email.');
      return;
    }

    setSavingEdit(true);
    try {
      await updateTechnician(technician.id, { ...editForm, name, email });
      setTechnicians((current) => current
        .map((item) => item.id === technician.id
          ? { ...item, name, email, receiveRequestEmails: Boolean(editForm.receiveRequestEmails) }
          : item)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))));
      setEditingId('');
    } catch (requestError) {
      setError(requestError.message || 'Unable to update the technician.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeactivateTechnician(technicianId) {
    setError('');
    try {
      await deactivateTechnician(technicianId);
      setTechnicians((current) => current.filter((technician) => technician.id !== technicianId));
      if (editingId === technicianId) setEditingId('');
    } catch (requestError) {
      setError(requestError.message || 'Unable to deactivate the technician.');
    }
  }

  return (
    <main className="app">
      <header className="page-header">
        <h1>Active Technicians</h1>
        <p>{technicians.length} active technician{technicians.length === 1 ? '' : 's'}</p>
      </header>

      <section className="technician-section">
        <h2>Add Technician</h2>
        <form className="technician-form" onSubmit={addTechnician}>
          <div className="form-row">
            <div className="form-field">
              <label htmlFor="technician-name">Name</label>
              <input id="technician-name" name="name" value={form.name} onChange={updateTechnicianField} />
            </div>
            <div className="form-field">
              <label htmlFor="technician-email">Email</label>
              <input id="technician-email" name="email" type="email" value={form.email} onChange={updateTechnicianField} />
            </div>
          </div>
          <label className="checkbox-field">
            <input
              name="receiveRequestEmails"
              type="checkbox"
              checked={form.receiveRequestEmails}
              onChange={updateTechnicianField}
            />
            <span>Receive emails any time a request is created or cleared</span>
          </label>
          <button className="submit-button" type="submit" disabled={submitting}>
            {submitting ? 'Adding...' : 'Add Technician'}
          </button>
        </form>
      </section>

      <section className="technician-section">
        <div className="technician-section-header">
          <h2>Technicians</h2>
          <button
            type="button"
            className="inactive-technicians-toggle"
            aria-expanded={showInactive}
            onClick={toggleInactiveTechnicians}
            disabled={loadingInactive}
          >
            <span>{loadingInactive ? 'Loading inactive technicians…' : showInactive ? 'Hide inactive technicians' : 'View inactive technicians'}</span>
            {!loadingInactive && <span className="inactive-technicians-toggle-icon" aria-hidden="true">{showInactive ? '−' : '+'}</span>}
          </button>
        </div>
        {loading && <p>Loading technicians...</p>}
        {error && <p className="error">{error}</p>}
        {!loading && !error && !technicians.length && <p>No active technicians.</p>}
        {!loading && technicians.length > 0 && (
          <div className="technician-list">
            {technicians.map((technician) => (
              <article className="technician-card" key={technician.id}>
                {editingId === technician.id ? (
                  <form className="technician-form technician-edit-form" onSubmit={(event) => saveTechnician(event, technician)}>
                    <div className="form-row">
                      <div className="form-field">
                        <label htmlFor={`technician-edit-name-${technician.id}`}>Name</label>
                        <input id={`technician-edit-name-${technician.id}`} name="name" value={editForm.name} onChange={updateEditField} />
                      </div>
                      <div className="form-field">
                        <label htmlFor={`technician-edit-email-${technician.id}`}>Email</label>
                        <input id={`technician-edit-email-${technician.id}`} name="email" type="email" value={editForm.email} onChange={updateEditField} />
                      </div>
                    </div>
                    <label className="checkbox-field">
                      <input
                        name="receiveRequestEmails"
                        type="checkbox"
                        checked={editForm.receiveRequestEmails}
                        onChange={updateEditField}
                      />
                      <span>Receive emails any time a request is created or cleared</span>
                    </label>
                    <div className="technician-actions">
                      <button className="submit-button" type="submit" disabled={savingEdit}>
                        {savingEdit ? 'Saving...' : 'Save'}
                      </button>
                      <button className="clear-request-button" type="button" onClick={() => setEditingId('')} disabled={savingEdit}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="technician-card-main">
                      <div className="technician-identity">
                        <strong>{technician.name}</strong>
                        <a href={`mailto:${technician.email}`}>{technician.email}</a>
                      </div>
                      {technician.receiveRequestEmails === true && (
                        <span
                          className="technician-email-opt-in"
                          title="Receives emails when requests are created or cleared"
                          aria-label="Receives emails when requests are created or cleared"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 20 16"
                            width="16"
                            height="13"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <rect x="1" y="1" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="1.5" />
                            <path d="M2 3L10 9L18 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </span>
                      )}
                    </div>
                    <div className="technician-actions">
                      <details className="request-actions-menu">
                        <summary aria-label={`More actions for ${technician.name}`} title="More actions">
                          <span aria-hidden="true">⋮</span>
                        </summary>
                        <div className="request-actions-menu-items" role="group" aria-label="Technician actions">
                          <button type="button" className="request-actions-menu-item" onClick={(event) => {
                            event.currentTarget.closest('details').open = false;
                            startEditing(technician);
                          }}>Edit</button>
                          <button type="button" className="request-actions-menu-item request-actions-menu-item--danger" onClick={(event) => {
                            event.currentTarget.closest('details').open = false;
                            handleDeactivateTechnician(technician.id);
                          }}>Deactivate</button>
                        </div>
                      </details>
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
        )}


        {showInactive && (
          <div className="inactive-technicians-section">
            <h3>Inactive Technicians</h3>
            {loadingInactive && <p>Loading inactive technicians...</p>}
            {!loadingInactive && inactiveTechnicians.length === 0 && (
              <p>No inactive technicians found.</p>
            )}
            {!loadingInactive && inactiveTechnicians.length > 0 && (
              <div className="technician-list">
                {inactiveTechnicians.map((technician) => (
                  <article className="technician-card" key={technician.id}>
                    <div className="technician-card-main">
                      <div className="technician-identity">
                        <strong>{technician.name || 'Unnamed technician'}</strong>
                        {technician.email && <a href={`mailto:${technician.email}`}>{technician.email}</a>}
                      </div>
                    </div>
                    <div className="technician-actions">
                      <details className="request-actions-menu">
                        <summary aria-label={`More actions for ${technician.name || 'technician'}`} title="More actions">
                          <span aria-hidden="true">⋮</span>
                        </summary>
                        <div className="request-actions-menu-items" role="group" aria-label="Technician actions">
                          <button
                            type="button"
                            className="request-actions-menu-item"
                            onClick={(event) => {
                              event.currentTarget.closest('details').open = false;
                              handleReactivateTechnician(technician);
                            }}
                            disabled={reactivatingId === technician.id}
                          >{reactivatingId === technician.id ? 'Reactivating...' : 'Reactivate'}</button>
                        </div>
                      </details>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
