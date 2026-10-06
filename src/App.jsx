import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, getDocs, serverTimestamp, Timestamp, updateDoc, doc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import './styles.css';

const serviceTypes = ['Tuning','Regulation','Voicing','Repair','Newly Unboxed','Newly Received','Sold Piano','C&A Rental','Event Prep','Selection Prep','Case Repair','Case Cleaning','Other'];

function PianoSearch({ pianos, value, onChange }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = pianos.find((piano) => piano.id === value);

  useEffect(() => {
    if (!open) return;
    function handleDocumentMouseDown(event) {
      if (!event.target.closest('.piano-search')) setOpen(false);
    }
    document.addEventListener('mousedown', handleDocumentMouseDown);
    return () => document.removeEventListener('mousedown', handleDocumentMouseDown);
  }, [open]);
  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return pianos;
    return pianos.filter((piano) =>
      [piano.referenceId,piano.make,piano.model,piano.serialNumber,piano.location]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(search))
    );
  }, [pianos, query]);

  if (selected) {
    return (
      <div className="selected-piano">
        <span><strong>{selected.referenceId}</strong> — {selected.make} {selected.model}{selected.serialNumber ? ' (' + selected.serialNumber + ')' : ''}</span>
        <button type="button" className="clear-button" onClick={() => onChange('')}>Remove</button>
      </div>
    );
  }

  return (
    <div className="piano-search">
      <input type="text" value={query} placeholder="Search by reference, make, model, serial number, or location"
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} autoComplete="off" />
      {open && (
        <div className="piano-search-results">
          {filtered.length ? filtered.map((piano) => (
            <button type="button" className="piano-search-option" key={piano.id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { onChange(piano.id); setQuery(''); setOpen(false); }}>
              <strong>{piano.referenceId || 'No reference'}</strong>
              <span>{piano.make} {piano.model}{piano.serialNumber ? ' · ' + piano.serialNumber : ''}{piano.location ? ' · ' + piano.location : ''}</span>
            </button>
          )) : <div className="piano-search-empty">No pianos found.</div>}
        </div>
      )}
    </div>
  );
}

function loadPianoRecords(setPianos, setError, setLoading) {
  getDocs(collection(db, 'pianos'))
    .then((snapshot) => setPianos(snapshot.docs.map((document) => ({ id: document.id, ...document.data() }))))
    .catch((requestError) => setError(requestError.message || 'Unable to load piano records.'))
    .finally(() => setLoading(false));
}

function PianoRecordsPage({ locations }) {
  const [pianos, setPianos] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState({ make: '', model: '', serialNumber: '', location: '' });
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
    setForm({ make: '', model: '', serialNumber: '', location: '' });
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
    setForm({ make: '', model: '', serialNumber: '', location: '' });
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

  return <main className="app">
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
      <button type="button" className="submit-button" onClick={startAddPiano} disabled={editingId === 'new'}>
        Add Piano
      </button>
    </div>

    {editingId && (
      <form className="service-request-form piano-form" onSubmit={savePiano}>
        <h2>{editingId === 'new' ? 'Add Piano' : 'Edit Piano'}</h2>
        <div className="form-row">
          <div className="form-field">
            <label htmlFor="piano-make">Make</label>
            <input id="piano-make" name="make" value={form.make} onChange={updatePianoField} />
          </div>
          <div className="form-field">
            <label htmlFor="piano-model">Model</label>
            <input id="piano-model" name="model" value={form.model} onChange={updatePianoField} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-field">
            <label htmlFor="piano-serial-number">Serial Number</label>
            <input id="piano-serial-number" name="serialNumber" value={form.serialNumber} onChange={updatePianoField} />
          </div>
          <div className="form-field">
            <label htmlFor="piano-location">Location</label>
            <select id="piano-location" name="location" value={form.location} onChange={updatePianoField}>
              <option value="">Select a location</option>
              {locations.filter((location) => location.active !== false).map((location) => (
                <option key={location.id} value={location.name}>{location.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="request-card-actions">
          <button className="submit-button" type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save Piano'}
          </button>
          <button type="button" className="clear-request-button" onClick={cancelPianoEdit} disabled={saving}>
            Cancel
          </button>
        </div>
      </form>
    )}

    {loading && <p>Loading piano records...</p>}
    {error && <p className="error">{error}</p>}
    {!loading && !error && !pianos.length && <p>No piano records found.</p>}
    {!loading && !error && pianos.length > 0 && !filteredPianos.length && <p>No piano records match your search.</p>}
    {!loading && !error && filteredPianos.length > 0 && <div className="table-container"><table className="piano-table">
      <thead><tr><th>Make</th><th>Model</th><th>Serial Number</th><th>Location</th><th>Actions</th></tr></thead>
      <tbody>{filteredPianos.map((piano) => <tr key={piano.id}>
        <td>{piano.make || '—'}</td><td>{piano.model || '—'}</td><td>{piano.serialNumber || '—'}</td><td>{piano.location || '—'}</td>
        <td>
          <button type="button" className="clear-request-button" onClick={() => startEditPiano(piano)} disabled={deletingId === piano.id}>Edit</button>
          <button type="button" className="clear-request-button" onClick={() => deletePiano(piano.id)} disabled={deletingId === piano.id}>
            {deletingId === piano.id ? 'Deleting...' : 'Delete'}
          </button>
        </td>
      </tr>)}</tbody>
    </table></div>}
  </main>;
}

function SettingsPage({ locations, setLocations, loading }) {
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  function startAdd() {
    setEditingId('new');
    setName('');
    setError('');
  }

  function startEdit(location) {
    setEditingId(location.id);
    setName(location.name);
    setError('');
  }

  function cancelEdit() {
    setEditingId('');
    setName('');
  }

  async function saveLocation(event) {
    event.preventDefault();
    const trimmedName = name.trim();
    setError('');

    if (!trimmedName) {
      setError('Please enter a location name.');
      return;
    }

    if (locations.some((location) =>
      location.name.toLowerCase() === trimmedName.toLowerCase() &&
      location.id !== editingId
    )) {
      setError('A location with that name already exists.');
      return;
    }

    setSaving(true);
    try {
      if (editingId === 'new') {
        const document = await addDoc(collection(db, 'locations'), {
          name: trimmedName,
          createdAt: serverTimestamp(),
        });
        setLocations((current) => [...current, { id: document.id, name: trimmedName }]
          .sort((a, b) => a.name.localeCompare(b.name)));
      } else {
        await updateDoc(doc(db, 'locations', editingId), { name: trimmedName });
        const oldLocation = locations.find((location) => location.id === editingId);
        if (oldLocation && oldLocation.name !== trimmedName) {
          const pianoSnapshot = await getDocs(collection(db, 'pianos'));
          const batch = writeBatch(db);
          pianoSnapshot.docs
            .filter((item) => item.data().location === oldLocation.name)
            .forEach((item) => batch.update(item.ref, { location: trimmedName }));
          await batch.commit();
        }
        setLocations((current) => current.map((location) =>
          location.id === editingId ? { ...location, name: trimmedName } : location
        ).sort((a, b) => a.name.localeCompare(b.name)));
      }
      cancelEdit();
    } catch (requestError) {
      setError(requestError.message || 'Unable to save the location.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteLocation(location) {
    setError('');
    setDeletingId(location.id);

    try {
      const [pianoSnapshot, requestSnapshot] = await Promise.all([
        getDocs(collection(db, 'pianos')),
        getDocs(collection(db, 'serviceRequests')),
      ]);

      const pianoIds = new Set(
        pianoSnapshot.docs
          .filter((item) => item.data().location === location.name)
          .map((item) => item.id)
      );
      const hasRequests = requestSnapshot.docs.some((item) => pianoIds.has(item.data().pianoId));

      if (hasRequests) {
        await updateDoc(doc(db, 'locations', location.id), { active: false });
        setLocations((current) => current.map((item) =>
          item.id === location.id ? { ...item, active: false } : item
        ));
        if (editingId === location.id) cancelEdit();
        return;
      }

      if (!window.confirm(`Delete the "${location.name}" location?`)) return;

      await deleteDoc(doc(db, 'locations', location.id));
      setLocations((current) => current.filter((item) => item.id !== location.id));
      if (editingId === location.id) cancelEdit();
    } catch (requestError) {
      setError(requestError.message || 'Unable to delete the location.');
    } finally {
      setDeletingId('');
    }
  }

  async function enableLocation(location) {
    setError('');
    try {
      await updateDoc(doc(db, 'locations', location.id), { active: true });
      setLocations((current) => current.map((item) =>
        item.id === location.id ? { ...item, active: true } : item
      ));
    } catch (requestError) {
      setError(requestError.message || 'Unable to enable the location.');
    }
  }

  return <main className="app">
    <header className="page-header">
      <h1>Settings</h1>
      <p>Manage locations used by piano records.</p>
    </header>

    <section className="settings-section">
      <div className="request-section-header">
        <h2>Locations</h2>
        <p>These locations appear in the Piano Records location dropdown.</p>
      </div>

      {editingId && (
        <form className="service-request-form settings-form" onSubmit={saveLocation}>
          <div className="form-field">
            <label htmlFor="location-name">Location name</label>
            <input
              id="location-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
          </div>
          <div className="request-card-actions settings-form-actions">
            <button className="submit-button" type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save Location'}
            </button>
            <button type="button" className="clear-request-button" onClick={cancelEdit} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="settings-actions">
        <button type="button" className="submit-button" onClick={startAdd} disabled={editingId === 'new'}>
          Add Location
        </button>
      </div>

      {loading && <p>Loading locations...</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !locations.length && <p>No locations configured.</p>}
      {!loading && locations.length > 0 && (
        <div className="settings-list">
          {locations.map((location) => (
            <div className={`settings-item${location.active === false ? ' settings-item--disabled' : ''}`} key={location.id}>
              <div>
                <strong>{location.name}</strong>
                {location.active === false && <span className="settings-item-status">Disabled</span>}
              </div>
              <div className="settings-item-actions">
                <button type="button" className="clear-request-button" onClick={() => startEdit(location)}>
                  Edit
                </button>
                {location.active === false ? (
                  <button type="button" className="clear-request-button" onClick={() => enableLocation(location)}>
                    Enable
                  </button>
                ) : (
                  <button type="button" className="clear-request-button" onClick={() => deleteLocation(location)} disabled={deletingId === location.id}>
                    {deletingId === location.id ? 'Checking...' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  </main>;
}

function ServiceRequestPage() {
  const [pianos, setPianos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ pianoId:'', serviceType:'', otherServiceType:'', dueDate:'', priority:'3', notes:'', requestConfirmationEmail:true });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => loadPianoRecords(setPianos, setError, setLoading), []);

  function updateField(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setSuccess(false);
  }

  async function submitRequest(event) {
    event.preventDefault();
    setError('');
    setSuccess(false);
    if (!form.pianoId || !form.serviceType || !form.dueDate || !form.notes.trim()) {
      setError('Please complete the piano, service type, due date, and notes/description fields.');
      return;
    }
    if (form.serviceType === 'Other' && !form.otherServiceType.trim()) {
      setError('Please specify the service type.');
      return;
    }
    setSubmitting(true);
    try {
      await addDoc(collection(db, 'serviceRequests'), {
        pianoId: form.pianoId,
        serviceType: form.serviceType,
        otherServiceType: form.serviceType === 'Other' ? form.otherServiceType.trim() : '',
        dueDate: form.dueDate,
        priority: Number(form.priority),
        notes: form.notes.trim(),
        requestConfirmationEmail: form.requestConfirmationEmail,
        status: 'open',
        createdAt: serverTimestamp(),
      });
      setForm({ pianoId:'', serviceType:'', otherServiceType:'', dueDate:'', priority:'3', notes:'', requestConfirmationEmail:true });
      setSuccess(true);
    } catch (requestError) {
      setError(requestError.message || 'Unable to submit the service request.');
    } finally {
      setSubmitting(false);
    }
  }

  return <main className="app">
    <header className="page-header"><h1>Service Request</h1><p>Submit a service request for a piano.</p></header>
    <form className="service-request-form" onSubmit={submitRequest}>
      <div className="form-field"><label>Piano</label>{loading ? <p>Loading pianos...</p> : <PianoSearch pianos={pianos} value={form.pianoId} onChange={(pianoId) => setForm((current) => ({ ...current, pianoId }))} />}</div>
      <div className="form-field"><label htmlFor="serviceType">Service type</label><select id="serviceType" name="serviceType" value={form.serviceType} onChange={updateField}><option value="">Select a service type</option>{serviceTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></div>
      {form.serviceType === 'Other' && <div className="form-field"><label htmlFor="otherServiceType">Other service type</label><input id="otherServiceType" name="otherServiceType" value={form.otherServiceType} onChange={updateField} placeholder="Enter service type" /></div>}
      <div className="form-row">
        <div className="form-field"><label htmlFor="dueDate">Due date</label><input id="dueDate" name="dueDate" type="date" value={form.dueDate} onChange={updateField} /></div>
        <div className="form-field"><label htmlFor="priority">Priority (1–5)</label><select id="priority" name="priority" value={form.priority} onChange={updateField}>{[1,2,3,4,5].map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select></div>
      </div>
      <div className="form-field"><label htmlFor="notes">Notes / description</label><textarea id="notes" name="notes" rows="6" value={form.notes} onChange={updateField} placeholder="Describe the service needed." /></div>
      <label className="checkbox-field"><input name="requestConfirmationEmail" type="checkbox" checked={form.requestConfirmationEmail} onChange={updateField} /><span>Request confirmation email</span></label>
      {error && <p className="error">{error}</p>}
      {success && <p className="success">Service request submitted successfully.</p>}
      <button className="submit-button" type="submit" disabled={submitting}>{submitting ? 'Submitting...' : 'Submit Service Request'}</button>
    </form>
  </main>;
}

function TechniciansPage() {
  const [technicians, setTechnicians] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '' });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getDocs(collection(db, 'technicians'))
      .then((snapshot) => {
        setTechnicians(
          snapshot.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .filter((technician) => technician.active !== false)
            .sort((a, b) =>
              String(a.name || '').localeCompare(String(b.name || ''))
            )
        );
      })
      .catch((requestError) =>
        setError(requestError.message || 'Unable to load technicians.')
      )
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
      const technician = {
        name,
        email,
        active: true,
        createdAt: serverTimestamp(),
      };
      const document = await addDoc(collection(db, 'technicians'), technician);
      setTechnicians((current) => [...current, { id: document.id, ...technician, createdAt: null }]
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))));
      setForm({ name: '', email: '' });
    } catch (requestError) {
      setError(requestError.message || 'Unable to add the technician.');
    } finally {
      setSubmitting(false);
    }
  }

  async function deactivateTechnician(technicianId) {
    setError('');
    try {
      await updateDoc(doc(db, 'technicians', technicianId), {
        active: false,
      });
      setTechnicians((current) => current.filter((technician) => technician.id !== technicianId));
    } catch (requestError) {
      setError(requestError.message || 'Unable to deactivate the technician.');
    }
  }

  return <main className="app">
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
                onClick={() => deactivateTechnician(technician.id)}
              >
                Deactivate
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  </main>;
}

function formatRequestType(request) {
  return request.serviceType === 'Other' && request.otherServiceType ? request.otherServiceType : request.serviceType;
}

function RequestEditForm({ request, pianos, onSave, onCancel, saving }) {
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
        <PianoSearch pianos={pianos} value={form.pianoId} onChange={(pianoId) => setForm((current) => ({ ...current, pianoId }))} />
      </div>
      <div className="form-field">
        <label htmlFor={`edit-service-type-${request.id}`}>Service type</label>
        <select id={`edit-service-type-${request.id}`} name="serviceType" value={form.serviceType} onChange={updateField}>
          <option value="">Select a service type</option>
          {serviceTypes.map((type) => <option key={type} value={type}>{type}</option>)}
        </select>
      </div>
      {form.serviceType === 'Other' && (
        <div className="form-field">
          <label htmlFor={`edit-other-service-type-${request.id}`}>Other service type</label>
          <input id={`edit-other-service-type-${request.id}`} name="otherServiceType" value={form.otherServiceType} onChange={updateField} />
        </div>
      )}
      <div className="form-row">
        <div className="form-field">
          <label htmlFor={`edit-due-date-${request.id}`}>Due date</label>
          <input id={`edit-due-date-${request.id}`} name="dueDate" type="date" value={form.dueDate} onChange={updateField} />
        </div>
        <div className="form-field">
          <label htmlFor={`edit-priority-${request.id}`}>Priority (1–5)</label>
          <select id={`edit-priority-${request.id}`} name="priority" value={form.priority} onChange={updateField}>
            {[1,2,3,4,5].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
          </select>
        </div>
      </div>
      <div className="form-field">
        <label htmlFor={`edit-notes-${request.id}`}>Notes / description</label>
        <textarea id={`edit-notes-${request.id}`} name="notes" rows="5" value={form.notes} onChange={updateField} />
      </div>
      <label className="checkbox-field">
        <input name="requestConfirmationEmail" type="checkbox" checked={form.requestConfirmationEmail} onChange={updateField} />
        <span>Request confirmation email</span>
      </label>
      {error && <p className="error">{error}</p>}
      <div className="request-edit-actions">
        <button type="button" className="clear-request-button" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="submit-button" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</button>
      </div>
    </form>
  );
}

function getLocalDateTimeValue(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
}

function TimeEntryForm({ onSubmit, onCancel, saving, technicians, submitLabel }) {
  const [hours, setHours] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [workedAt, setWorkedAt] = useState(getLocalDateTimeValue());
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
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
    });
    if (saved) onCancel();
  }

  return (
    <form className="clear-request-form" onSubmit={submit}>
      <div className="form-row">
        <div className="form-field">
          <label htmlFor={`hours-spent-${submitLabel}`}>Hours spent</label>
          <input id={`hours-spent-${submitLabel}`} type="number" min="0.25" step="0.25" value={hours} onChange={(event) => { setHours(event.target.value); setError(''); }} />
        </div>
        <div className="form-field">
          <label htmlFor={`technician-${submitLabel}`}>Technician</label>
          <select id={`technician-${submitLabel}`} value={technicianId} onChange={(event) => { setTechnicianId(event.target.value); setError(''); }}>
            <option value="">Select technician</option>
            {technicians.map((technician) => <option key={technician.id} value={technician.id}>{technician.name}</option>)}
          </select>
        </div>
      </div>
      <div className="form-field">
        <label htmlFor={`worked-at-${submitLabel}`}>When</label>
        <input id={`worked-at-${submitLabel}`} type="datetime-local" value={workedAt} onChange={(event) => { setWorkedAt(event.target.value); setError(''); }} />
      </div>
      {error && <p className="error">{error}</p>}
      <div className="request-edit-actions">
        <button type="button" className="clear-request-button" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="submit-button" disabled={saving}>{saving ? 'Saving...' : submitLabel}</button>
      </div>
    </form>
  );
}

function RequestGroup({ title, requests, pianos, active, onClear, clearingId, onUpdate, updatingId, onDelete, deletingId, technicians, onLogTime, loggingId, onReopen }) {
  const [expandedPianoId, setExpandedPianoId] = useState('');
  const [editingRequestId, setEditingRequestId] = useState('');
  const [clearingRequestId, setClearingRequestId] = useState('');
  const [loggingRequestId, setLoggingRequestId] = useState('');

  const requestsByPiano = useMemo(() => {
    const groups = new Map();
    requests.forEach((request) => {
      if (!groups.has(request.pianoId)) groups.set(request.pianoId, []);
      groups.get(request.pianoId).push(request);
    });
    groups.forEach((items) => items.sort((a, b) => {
      if (active) {
        const priorityDifference = Number(b.priority || 0) - Number(a.priority || 0);
        if (priorityDifference) return priorityDifference;
        return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
      }
      return String(b.clearedAt?.toDate ? b.clearedAt.toDate().getTime() : 0)
        - String(a.clearedAt?.toDate ? a.clearedAt.toDate().getTime() : 0);
    }));
    return groups;
  }, [requests, active]);

  const pianoRows = useMemo(() => {
    return Array.from(requestsByPiano.entries())
      .map(([pianoId, pianoRequests]) => ({
        piano: pianos.find((item) => item.id === pianoId),
        pianoId,
        requests: pianoRequests,
      }))
      .sort((a, b) => String(a.piano?.referenceId || a.pianoId).localeCompare(String(b.piano?.referenceId || b.pianoId)));
  }, [pianos, requestsByPiano]);

  if (!pianoRows.length) return null;

  return (
    <div className="active-request-list">
      {pianoRows.map(({ piano, pianoId, requests: pianoRequests }) => {
        const expanded = expandedPianoId === pianoId;
        return (
          <section className="active-request-piano" key={pianoId}>
            <button type="button" className="active-request-piano-header" onClick={() => setExpandedPianoId(expanded ? '' : pianoId)}>
              <span className="active-request-piano-info">
                <strong>{piano ? [piano.make, piano.model].filter(Boolean).join(' ') || 'Piano record not found' : 'Piano record not found'}{piano?.serialNumber ? ` - ${piano.serialNumber}` : ''}</strong>
              </span>
              <span className="active-request-piano-meta">
                {pianoRequests.length} request{pianoRequests.length === 1 ? '' : 's'}
                <span className="expand-indicator">{expanded ? '−' : '+'}</span>
              </span>
            </button>
            {expanded && (
              <div className="active-request-details">
                {pianoRequests.map((request) => (
                  <article className="active-request-card" key={request.id}>
                    {clearingRequestId === request.id ? (
                      <TimeEntryForm
                        technicians={technicians}
                        onSubmit={(entry) => onClear(request.id, entry)}
                        onCancel={() => setClearingRequestId('')}
                        saving={clearingId === request.id}
                        submitLabel="Clear Request"
                      />
                    ) : loggingRequestId === request.id ? (
                      <TimeEntryForm
                        technicians={technicians}
                        onSubmit={(entry) => onLogTime(request.id, entry)}
                        onCancel={() => setLoggingRequestId('')}
                        saving={loggingId === request.id}
                        submitLabel="Log Hours"
                      />
                    ) : editingRequestId === request.id ? (
                      <RequestEditForm
                        request={request}
                        pianos={pianos}
                        onSave={onUpdate}
                        onCancel={() => setEditingRequestId('')}
                        saving={updatingId === request.id}
                      />
                    ) : <>
                    <div className="active-request-card-main">
                      <div className="active-request-card-heading">
                        <strong>{formatRequestType(request)}</strong>
                        <span className="priority-label">Priority {request.priority ?? '—'}</span>
                      </div>
                      <dl className="request-summary">
                        <div><dt>Due</dt><dd>{request.dueDate || '—'}</dd></div>
                        <div><dt>Requested</dt><dd>{request.createdAt?.toDate ? request.createdAt.toDate().toLocaleDateString() : '—'}</dd></div>
                        {!active && <div><dt>Cleared</dt><dd>{request.clearedAt?.toDate ? request.clearedAt.toDate().toLocaleDateString() : '—'}</dd></div>}
                      </dl>
                      <p>{request.notes || 'No notes provided.'}</p>
                      <div className="request-time-log">
                        <strong>Time Logged</strong>
                        {request.timeEntries?.length ? (
                          <div className="request-time-log-list">
                            {request.timeEntries
                              .slice()
                              .sort((a, b) => String(b.workedAt?.toDate ? b.workedAt.toDate().getTime() : 0) - String(a.workedAt?.toDate ? a.workedAt.toDate().getTime() : 0))
                              .map((entry) => {
                                const technician = technicians.find((item) => item.id === entry.technicianId);
                                return (
                                  <div className="request-time-log-entry" key={entry.id}>
                                    <span>{technician?.name || 'Unknown technician'}</span>
                                    <span>{Number(entry.hours).toLocaleString(undefined, { maximumFractionDigits: 2 })} hour{Number(entry.hours) === 1 ? '' : 's'}</span>
                                    <span>{entry.workedAt?.toDate ? entry.workedAt.toDate().toLocaleString() : '—'}</span>
                                  </div>
                                );
                              })}
                            <div className="request-time-log-total">
                              Total: {request.timeEntries.reduce((sum, entry) => sum + Number(entry.hours || 0), 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} hours
                            </div>
                          </div>
                        ) : <span className="request-time-log-empty">No time logged.</span>}
                      </div>
                    </div>
                    <div className="request-card-actions">
                      {active && (
                        <>
                          <button type="button" className="clear-request-button" disabled={deletingId === request.id || clearingId === request.id || loggingId === request.id} onClick={() => onDelete(request.id)}>
                            {deletingId === request.id ? 'Deleting...' : 'Delete Request'}
                          </button>
                          <button type="button" className="clear-request-button" disabled={updatingId === request.id || clearingId === request.id || loggingId === request.id} onClick={() => setEditingRequestId(request.id)}>
                            Edit Request
                          </button>
                          <button type="button" className="clear-request-button" disabled={updatingId === request.id || clearingId === request.id || loggingId === request.id} onClick={() => setClearingRequestId(request.id)}>
                            Clear Request
                          </button>
                        </>
                      )}
                      {active ? (
                        <button type="button" className="clear-request-button" disabled={clearingId === request.id || loggingId === request.id} onClick={() => setLoggingRequestId(request.id)}>
                          Log Hours
                        </button>
                      ) : (
                        <button type="button" className="clear-request-button" disabled={updatingId === request.id} onClick={() => onReopen(request.id)}>
                          Reopen Request
                        </button>
                      )}
                    </div>
                    </>}
                  </article>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ActiveRequestsPage() {
  const [pianos, setPianos] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clearingId, setClearingId] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [loggingId, setLoggingId] = useState('');
  const [technicians, setTechnicians] = useState([]);

  useEffect(() => {
    Promise.all([
      getDocs(collection(db, 'pianos')),
      getDocs(collection(db, 'serviceRequests')),
      getDocs(collection(db, 'technicians')),
    ])
      .then(([pianoSnapshot, requestSnapshot, technicianSnapshot]) => {
        setPianos(pianoSnapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
        const loadedRequests = requestSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
        return Promise.all(loadedRequests.map(async (request) => {
          const timeSnapshot = await getDocs(collection(db, 'serviceRequests', request.id, 'timeEntries'));
          return {
            ...request,
            timeEntries: timeSnapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
          };
        })).then((requestsWithTime) => {
          setRequests(requestsWithTime);
        }).then(() => setTechnicians(technicianSnapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .filter((technician) => technician.active !== false)
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))));
      })
      .catch((requestError) => setError(requestError.message || 'Unable to load service requests.'))
      .finally(() => setLoading(false));
  }, []);

  async function clearRequest(requestId, entry) {
    setError('');
    setClearingId(requestId);
    try {
      const batch = writeBatch(db);
      const requestRef = doc(db, 'serviceRequests', requestId);
      const entryRef = doc(collection(db, 'serviceRequests', requestId, 'timeEntries'));
      batch.set(entryRef, {
        hours: entry.hours,
        technicianId: entry.technicianId,
        workedAt: entry.workedAt,
        loggedAt: serverTimestamp(),
      });
      batch.update(requestRef, {
        status: 'cleared',
        clearedAt: serverTimestamp(),
      });
      await batch.commit();
      setRequests((current) => current.map((request) =>
        request.id === requestId ? {
          ...request,
          status: 'cleared',
          clearedAt: { toDate: () => new Date() },
          timeEntries: [...(request.timeEntries || []), {
            id: entryRef.id,
            hours: entry.hours,
            technicianId: entry.technicianId,
            workedAt: entry.workedAt,
          }],
        } : request
      ));
      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to clear the service request.');
      return false;
    } finally {
      setClearingId('');
    }
  }

  async function logTime(requestId, entry) {
    setError('');
    setLoggingId(requestId);
    try {
      const entryRef = await addDoc(collection(db, 'serviceRequests', requestId, 'timeEntries'), {
        hours: entry.hours,
        technicianId: entry.technicianId,
        workedAt: entry.workedAt,
        loggedAt: serverTimestamp(),
      });
      setRequests((current) => current.map((request) =>
        request.id === requestId ? {
          ...request,
          timeEntries: [...(request.timeEntries || []), {
            id: entryRef.id,
            hours: entry.hours,
            technicianId: entry.technicianId,
            workedAt: entry.workedAt,
          }],
        } : request
      ));
      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to log the service time.');
      return false;
    } finally {
      setLoggingId('');
    }
  }

  async function reopenRequest(requestId) {
    setError('');
    setUpdatingId(requestId);
    try {
      await updateDoc(doc(db, 'serviceRequests', requestId), {
        status: 'open',
        clearedAt: null,
      });
      setRequests((current) => current.map((request) =>
        request.id === requestId
          ? { ...request, status: 'open', clearedAt: null }
          : request
      ));
      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to reopen the service request.');
      return false;
    } finally {
      setUpdatingId('');
    }
  }

  async function updateRequest(requestId, updates) {
    setError('');
    setUpdatingId(requestId);
    try {
      await updateDoc(doc(db, 'serviceRequests', requestId), updates);
      setRequests((current) => current.map((request) =>
        request.id === requestId ? { ...request, ...updates } : request
      ));
      return true;
    } catch (requestError) {
      setError(requestError.message || 'Unable to update the service request.');
      return false;
    } finally {
      setUpdatingId('');
    }
  }

  async function deleteRequest(requestId) {
    setError('');
    setDeletingId(requestId);
    try {
      const timeSnapshot = await getDocs(collection(db, 'serviceRequests', requestId, 'timeEntries'));
      await Promise.all(timeSnapshot.docs.map((item) => deleteDoc(item.ref)));
      await deleteDoc(doc(db, 'serviceRequests', requestId));
      setRequests((current) => current.filter((request) => request.id !== requestId));
    } catch (requestError) {
      setError(requestError.message || 'Unable to delete the service request.');
    } finally {
      setDeletingId('');
    }
  }

  const activeRequests = useMemo(() => requests.filter((request) => request.status === 'open'), [requests]);
  const clearedRequests = useMemo(() => requests.filter((request) => request.status === 'cleared'), [requests]);

  return <main className="app">
    <header className="page-header">
      <h1>Service Requests</h1>
      <p>{activeRequests.length} active request{activeRequests.length === 1 ? '' : 's'} · {clearedRequests.length} cleared</p>
    </header>
    {loading && <p>Loading service requests...</p>}
    {error && <p className="error">{error}</p>}
    {!loading && !error && !activeRequests.length && !clearedRequests.length && <p>No service requests.</p>}

    {!loading && !error && activeRequests.length > 0 && (
      <section className="request-history-section">
        <div className="request-section-header">
          <h2>Active Requests</h2>
          <p>Open service requests grouped by piano.</p>
        </div>
        <RequestGroup
          title="Active Requests"
          requests={activeRequests}
          pianos={pianos}
          active
          onClear={clearRequest}
          clearingId={clearingId}
          onUpdate={updateRequest}
          updatingId={updatingId}
          onDelete={deleteRequest}
          deletingId={deletingId}
          technicians={technicians}
          onLogTime={logTime}
          loggingId={loggingId}
          onReopen={reopenRequest}
        />
      </section>
    )}

    {!loading && !error && clearedRequests.length > 0 && (
      <section className="request-history-section">
        <div className="request-section-header">
          <h2>Request History</h2>
          <p>Previously cleared service requests grouped by piano.</p>
        </div>
        <RequestGroup
          title="Request History"
          requests={clearedRequests}
          pianos={pianos}
          active={false}
          onClear={clearRequest}
          clearingId={clearingId}
          onUpdate={updateRequest}
          updatingId={updatingId}
          onDelete={deleteRequest}
          deletingId={deletingId}
          technicians={technicians}
          onLogTime={logTime}
          loggingId={loggingId}
        />
      </section>
    )}
  </main>;
}

function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [locations, setLocations] = useState([]);
  const [locationsLoading, setLocationsLoading] = useState(true);

  useEffect(() => {
    getDocs(collection(db, 'locations'))
      .then((snapshot) => {
        let loaded = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .filter((location) => location.name);

        if (!loaded.length) {
          return Promise.all(
            ['Waltham', 'Newton'].map((name) =>
              addDoc(collection(db, 'locations'), {
                name,
                createdAt: serverTimestamp(),
              })
            )
          ).then((documents) => {
            loaded = documents.map((document, index) => ({
              id: document.id,
              name: ['Waltham', 'Newton'][index],
            }));
            setLocations(loaded.sort((a, b) => a.name.localeCompare(b.name)));
          });
        }

        setLocations(loaded.sort((a, b) => a.name.localeCompare(b.name)));
        return null;
      })
      .catch(() => setLocations([]))
      .finally(() => setLocationsLoading(false));
  }, []);
  useEffect(() => {
    const handlePopState = () => setPath(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  function navigate(event, destination) {
    event.preventDefault();
    window.history.pushState({}, '', destination);
    setPath(destination);
  }
  return <>
    <nav className="navigation"><div className="navigation-inner">
      <a href="/pianos" className={path === '/pianos' ? 'active' : ''} onClick={(event) => navigate(event, '/pianos')}>Piano Records</a>
      <a href="/service-request" className={path === '/service-request' ? 'active' : ''} onClick={(event) => navigate(event, '/service-request')}>Service Request</a>
      <a href="/active-requests" className={path === '/active-requests' ? 'active' : ''} onClick={(event) => navigate(event, '/active-requests')}>Active Requests</a>
      <a href="/technicians" className={path === '/technicians' ? 'active' : ''} onClick={(event) => navigate(event, '/technicians')}>Technicians</a>
      <a href="/settings" className={path === '/settings' ? 'active' : ''} onClick={(event) => navigate(event, '/settings')}>Settings</a>
    </div></nav>
    {path === '/service-request'
      ? <ServiceRequestPage />
      : path === '/active-requests'
        ? <ActiveRequestsPage />
        : path === '/technicians'
          ? <TechniciansPage />
          : path === '/settings'
            ? <SettingsPage locations={locations} setLocations={setLocations} loading={locationsLoading} />
            : <PianoRecordsPage locations={locations} />}
  </>;
}

export default App;
