import { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';

export default function SettingsPage({ locations, setLocations, loading }) {
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [defaultDueDays, setDefaultDueDays] = useState('14');
  const [dueDateSaving, setDueDateSaving] = useState(false);

  useEffect(() => {
    getDoc(doc(db, 'settings', 'serviceRequests'))
      .then((snapshot) => {
        if (snapshot.exists() && Number.isInteger(Number(snapshot.data().defaultDueDays)) && Number(snapshot.data().defaultDueDays) >= 0) {
          setDefaultDueDays(String(snapshot.data().defaultDueDays));
        }
      })
      .catch((requestError) => setError(requestError.message || 'Unable to load service request settings.'));
  }, []);

  async function saveDefaultDueDays(event) {
    event.preventDefault();
    setError('');
    const days = Number(defaultDueDays);
    if (!Number.isInteger(days) || days < 0) {
      setError('Default due date must be a whole number of days, 0 or greater.');
      return;
    }
    setDueDateSaving(true);
    try {
      await setDoc(doc(db, 'settings', 'serviceRequests'), { defaultDueDays: days }, { merge: true });
    } catch (requestError) {
      setError(requestError.message || 'Unable to save the default due date.');
    } finally {
      setDueDateSaving(false);
    }
  }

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
        setLocations((current) => [
          ...current,
          { id: document.id, name: trimmedName },
        ].sort((a, b) => a.name.localeCompare(b.name)));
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

  return (
    <main className="app">
      <header className="page-header">
        <h1>Settings</h1>
        <p>Manage locations used by piano records.</p>
      </header>

      <section className="settings-section settings-section--due-date">
        <form className="service-request-form settings-form" onSubmit={saveDefaultDueDays}>
          <div className="request-section-header">
            <h2>Service Request Defaults</h2>
            <p>Set the default due date for new service requests submitted without a due date.</p>
          </div>
          <div className="form-field">
            <label htmlFor="default-due-days">Default due date (days)</label>
            <input id="default-due-days" type="number" min="0" step="1" value={defaultDueDays} onChange={(event) => setDefaultDueDays(event.target.value)} />
            <p className="settings-help">For example, 14 days means a request submitted today will be due 14 days from today.</p>
          </div>
          <button className="submit-button" type="submit" disabled={dueDateSaving}>
            {dueDateSaving ? 'Saving...' : 'Save Default Due Date'}
          </button>
        </form>
      </section>

      <section className="settings-section settings-section--locations">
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
              <div
                className={`settings-item${location.active === false ? ' settings-item--disabled' : ''}`}
                key={location.id}
              >
                <div>
                  <strong>{location.name}</strong>
                  {location.active === false && (
                    <span className="settings-item-status">Disabled</span>
                  )}
                </div>

                <div className="settings-item-actions">
                  <button
                    type="button"
                    className="clear-request-button"
                    onClick={() => startEdit(location)}
                  >
                    Edit
                  </button>

                  {location.active === false ? (
                    <button
                      type="button"
                      className="clear-request-button"
                      onClick={() => enableLocation(location)}
                    >
                      Enable
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="clear-request-button"
                      onClick={() => deleteLocation(location)}
                      disabled={deletingId === location.id}
                    >
                      {deletingId === location.id ? 'Checking...' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
