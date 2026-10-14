import { useEffect, useMemo, useState } from 'react';
import { createPiano, deletePiano, getPianos, updatePiano } from '../services/pianos';

const emptyForm = { make: '', model: '', serialNumber: '', location: '' };

function PianoForm({ form, locations, saving, onChange, onSubmit, onCancel, isNew }) {
  return (
    <form className="service-request-form piano-form" onSubmit={onSubmit}>
      <h2>{isNew ? 'Add Piano' : 'Edit Piano'}</h2>

      <div className="form-row">
        <div className="form-field">
          <label htmlFor="piano-make">Make</label>
          <input id="piano-make" name="make" value={form.make} onChange={onChange} />
        </div>
        <div className="form-field">
          <label htmlFor="piano-model">Model</label>
          <input id="piano-model" name="model" value={form.model} onChange={onChange} />
        </div>
      </div>

      <div className="form-row">
        <div className="form-field">
          <label htmlFor="piano-serial-number">Serial Number</label>
          <input id="piano-serial-number" name="serialNumber" value={form.serialNumber} onChange={onChange} />
        </div>
        <div className="form-field">
          <label htmlFor="piano-location">Location</label>
          <select id="piano-location" name="location" value={form.location} onChange={onChange}>
            <option value="">Select a location</option>
            {locations
              .filter((location) => location.active !== false)
              .map((location) => (
                <option key={location.id} value={location.name}>{location.name}</option>
              ))}
          </select>
        </div>
      </div>

      <div className="request-card-actions">
        <button className="submit-button" type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Save Piano'}
        </button>
        <button type="button" className="clear-request-button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function PianoRecordsPage({ locations, onNavigate }) {
  const [pianos, setPianos] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  useEffect(() => {
    getPianos()
      .then(setPianos)
      .catch((requestError) => setError(requestError.message || 'Unable to load piano records.'))
      .finally(() => setLoading(false));
  }, []);

  const filteredPianos = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return pianos;

    return pianos.filter((piano) =>
      [piano.make, piano.model, piano.serialNumber, piano.location]
        .some((value) => String(value || '').toLowerCase().includes(query))
    );
  }, [pianos, search]);

  function updatePianoField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setError('');
  }

  function startAddPiano() {
    setEditingId('new');
    setForm(emptyForm);
    setError('');
  }

  function startEditPiano(piano) {
    setEditingId(piano.id);
    setForm({
      make: piano.make || '',
      model: piano.model || '',
      serialNumber: piano.serialNumber || '',
      location: piano.location || '',
    });
    setError('');
  }

  function cancelPianoEdit() {
    setEditingId('');
    setForm(emptyForm);
  }

  async function savePiano(event) {
    event.preventDefault();
    setError('');

    const pianoData = {
      make: form.make.trim(),
      model: form.model.trim(),
      serialNumber: form.serialNumber.trim(),
      location: form.location.trim(),
    };

    if (!pianoData.make || !pianoData.model || !pianoData.serialNumber) {
      setError('Please enter the make, model, and serial number.');
      return;
    }

    setSaving(true);
    try {
      const piano = editingId === 'new'
        ? await createPiano(pianoData)
        : await updatePiano(editingId, pianoData);

      if (editingId === 'new') {
        setPianos((current) => [...current, piano]);
      } else {
        setPianos((current) => current.map((item) =>
          item.id === editingId ? piano : item
        ));
      }

      cancelPianoEdit();
    } catch (requestError) {
      setError(requestError.message || 'Unable to save the piano record.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePiano(pianoId) {
    if (!window.confirm('Delete this piano record?')) return;

    setError('');
    setDeletingId(pianoId);

    try {
      await deletePiano(pianoId);
      setPianos((current) => current.filter((piano) => piano.id !== pianoId));
      if (editingId === pianoId) cancelPianoEdit();
    } catch (requestError) {
      setError(requestError.message || 'Unable to delete the piano record.');
    } finally {
      setDeletingId('');
    }
  }

  return (
    <main className="app">
      <header className="page-header">
        <h1>Piano Records</h1>
        <p>{filteredPianos.length} of {pianos.length} piano records</p>
      </header>

      <div className="piano-record-actions">
        <div className="piano-search">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search pianos..."
            aria-label="Search piano records"
          />
        </div>
        <button
          type="button"
          className="submit-button"
          onClick={startAddPiano}
          disabled={editingId === 'new'}
        >
          Add Piano
        </button>
      </div>

      {editingId && (
        <PianoForm
          form={form}
          locations={locations}
          saving={saving}
          onChange={updatePianoField}
          onSubmit={savePiano}
          onCancel={cancelPianoEdit}
          isNew={editingId === 'new'}
        />
      )}

      {loading && <p>Loading piano records...</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !error && !pianos.length && <p>No piano records found.</p>}
      {!loading && !error && pianos.length > 0 && !filteredPianos.length && (
        <p>No piano records match your search.</p>
      )}

      {!loading && !error && filteredPianos.length > 0 && (
        <div className="piano-list">
          {filteredPianos.map((piano) => (
            <article
              className="piano-card piano-card-clickable"
              key={piano.id}
              role="link"
              tabIndex={0}
              onClick={() => onNavigate?.(`/pianos/${encodeURIComponent(piano.id)}`)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onNavigate?.(`/pianos/${encodeURIComponent(piano.id)}`);
                }
              }}
            >
              <div className="piano-card-details">
                <div><span>Make</span><strong>{piano.make || '—'}</strong></div>
                <div><span>Model</span><strong>{piano.model || '—'}</strong></div>
                <div><span>Serial Number</span><strong>{piano.serialNumber || '—'}</strong></div>
                <div><span>Location</span><strong>{piano.location || '—'}</strong></div>
              </div>
              <div className="piano-card-actions">
                <button
                  type="button"
                  className="clear-request-button"
                  onClick={(event) => { event.stopPropagation(); startEditPiano(piano); }}
                  disabled={deletingId === piano.id}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="clear-request-button"
                  onClick={(event) => { event.stopPropagation(); handleDeletePiano(piano.id); }}
                  disabled={deletingId === piano.id}
                >
                  {deletingId === piano.id ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
