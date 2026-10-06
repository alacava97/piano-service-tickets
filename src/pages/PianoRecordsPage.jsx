import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

const emptyForm = { make: '', model: '', serialNumber: '', location: '' };

function loadPianoRecords(setPianos, setError, setLoading) {
  getDocs(collection(db, 'pianos'))
    .then((snapshot) => {
      setPianos(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
    })
    .catch((requestError) => setError(requestError.message || 'Unable to load piano records.'))
    .finally(() => setLoading(false));
}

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

export default function PianoRecordsPage({ locations }) {
  const [pianos, setPianos] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  useEffect(() => loadPianoRecords(setPianos, setError, setLoading), []);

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
      if (editingId === 'new') {
        const document = await addDoc(collection(db, 'pianos'), {
          ...pianoData,
          createdAt: serverTimestamp(),
        });
        setPianos((current) => [...current, { id: document.id, ...pianoData }]);
      } else {
        await updateDoc(doc(db, 'pianos', editingId), pianoData);
        setPianos((current) => current.map((piano) =>
          piano.id === editingId ? { ...piano, ...pianoData } : piano
        ));
      }

      cancelPianoEdit();
    } catch (requestError) {
      setError(requestError.message || 'Unable to save the piano record.');
    } finally {
      setSaving(false);
    }
  }

  async function deletePiano(pianoId) {
    if (!window.confirm('Delete this piano record?')) return;

    setError('');
    setDeletingId(pianoId);

    try {
      await deleteDoc(doc(db, 'pianos', pianoId));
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
        <>
          <div className="table-container piano-table-desktop">
            <table className="piano-table">
              <thead>
                <tr>
                  <th>Make</th>
                  <th>Model</th>
                  <th>Serial Number</th>
                  <th>Location</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredPianos.map((piano) => (
                  <tr key={piano.id}>
                    <td>{piano.make || '—'}</td>
                    <td>{piano.model || '—'}</td>
                    <td>{piano.serialNumber || '—'}</td>
                    <td>{piano.location || '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="clear-request-button"
                        onClick={() => startEditPiano(piano)}
                        disabled={deletingId === piano.id}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="clear-request-button"
                        onClick={() => deletePiano(piano.id)}
                        disabled={deletingId === piano.id}
                      >
                        {deletingId === piano.id ? 'Deleting...' : 'Delete'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="piano-list-mobile">
            {filteredPianos.map((piano) => (
              <article className="piano-card" key={piano.id}>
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
                    onClick={() => startEditPiano(piano)}
                    disabled={deletingId === piano.id}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="clear-request-button"
                    onClick={() => deletePiano(piano.id)}
                    disabled={deletingId === piano.id}
                  >
                    {deletingId === piano.id ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}}
    </main>
  );
}
