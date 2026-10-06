import { useEffect, useState } from 'react';
import { createTechnician, deactivateTechnician, getActiveTechnicians } from '../services/technicians';

export default function TechniciansPage() {
  const [technicians, setTechnicians] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '' });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getActiveTechnicians()
      .then(setTechnicians)
      .catch((requestError) => setError(requestError.message || 'Unable to load technicians.'))
      .finally(() => setLoading(false));
  }, []);

  function updateTechnicianField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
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
      const technician = await createTechnician(name, email);
      setTechnicians((current) =>
        [...current, technician].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      );
      setForm({ name: '', email: '' });
    } catch (requestError) {
      setError(requestError.message || 'Unable to add the technician.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeactivateTechnician(technicianId) {
    setError('');
    try {
      await deactivateTechnician(technicianId);
      setTechnicians((current) => current.filter((technician) => technician.id !== technicianId));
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
          <button className="submit-button" type="submit" disabled={submitting}>
            {submitting ? 'Adding...' : 'Add Technician'}
          </button>
        </form>
      </section>

      <section className="technician-section">
        <h2>Technicians</h2>
        {loading && <p>Loading technicians...</p>}
        {error && <p className="error">{error}</p>}
        {!loading && !error && !technicians.length && <p>No active technicians.</p>}
        {!loading && !error && technicians.length > 0 && (
          <div className="technician-list">
            {technicians.map((technician) => (
              <article className="technician-card" key={technician.id}>
                <div>
                  <strong>{technician.name}</strong>
                  <a href={`mailto:${technician.email}`}>{technician.email}</a>
                </div>
                <button
                  type="button"
                  className="clear-request-button"
                  onClick={() => handleDeactivateTechnician(technician.id)}
                >
                  Deactivate
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
