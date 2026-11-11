import { useEffect, useRef, useState } from 'react';
import { auth } from '../firebase';
import { APPS_SCRIPT_URL } from '../constants/appsScript';
import { createLocation, deleteLocation as deleteLocationRecord, setLocationActive, updateLocation } from '../services/locations';
import { getServiceRequestSettings, getServiceTypes, locationHasServiceRequests, renamePianoLocation, saveDefaultDueDays as saveDefaultDueDaysRecord, saveServiceTypes as saveServiceTypesRecord } from '../services/settings';


function normalizeClientSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getClientSearchText(client) {
  // Search actual client data, not the synthetic "Company / institution"
  // label; otherwise generic words can match every company record.
  return normalizeClientSearch([
    client.name,
    client.detail,
    client.clientType,
    client.searchString,
  ].filter(Boolean).join(' '));
}

export default function SettingsPage({ locations, setLocations, loading }) {
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [defaultDueDays, setDefaultDueDays] = useState('14');
  const [dueDateSaving, setDueDateSaving] = useState(false);
  const [serviceTypes, setServiceTypes] = useState([]);
  const [serviceTypeSaving, setServiceTypeSaving] = useState(false);
  const [editingServiceType, setEditingServiceType] = useState(null);
  const [serviceTypeError, setServiceTypeError] = useState('');
  const [newServiceTypeName, setNewServiceTypeName] = useState('');
  const [showNewServiceTypeForm, setShowNewServiceTypeForm] = useState(false);
  const [gazelleClientId, setGazelleClientId] = useState('');
  const [gazelleClientSearch, setGazelleClientSearch] = useState('');
  const [gazelleClientMenuOpen, setGazelleClientMenuOpen] = useState(false);
  const [gazelleClients, setGazelleClients] = useState([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [clientsError, setClientsError] = useState('');
  const bridgeRef = useRef(null);
  const requestIdRef = useRef('');
  const clientsRequestStartedRef = useRef(false);

  useEffect(() => {
    getServiceTypes()
      .then(setServiceTypes)
      .catch((requestError) => setServiceTypeError(requestError.message || 'Unable to load service types.'));
    getServiceRequestSettings()
      .then((settings) => {
        if (Number.isInteger(Number(settings.defaultDueDays)) && Number(settings.defaultDueDays) >= 0) {
          setDefaultDueDays(String(settings.defaultDueDays));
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
      await saveDefaultDueDaysRecord(days);
    } catch (requestError) {
      setError(requestError.message || 'Unable to save the default due date.');
    } finally {
      setDueDateSaving(false);
    }
  }


  function updateServiceType(index, field, value) {
    setServiceTypes((current) => current.map((item, itemIndex) => itemIndex === index
      ? { ...item, [field]: value }
      : item));
    setServiceTypeError('');
  }

  async function saveServiceType(index) {
    setServiceTypeError('');
    const current = serviceTypes[index];
    if (!current?.name.trim()) {
      setServiceTypeError('Service type needs a name.');
      return false;
    }
    const trimmedName = current.name.trim();
    if (serviceTypes.some((item, itemIndex) => itemIndex !== index && item.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      setServiceTypeError('Service type names must be unique.');
      return false;
    }

    const knownNames = new Set(serviceTypes.map((item, itemIndex) => itemIndex === index ? trimmedName : item.name.trim()));
    const normalized = serviceTypes.map((item, itemIndex) => ({
      ...item,
      name: itemIndex === index ? trimmedName : item.name.trim(),
      category: ['Tech', 'Case', 'Other'].includes(item.category) ? item.category : 'Other',
      isTuning: Boolean(item.isTuning),
      triggerMultiple: Boolean(item.triggerMultiple ?? (item.triggers || []).length),
      triggers: item.triggerMultiple === false ? [] : [...new Set((item.triggers || []).map((name) => name === current.name ? trimmedName : name).filter((name) => knownNames.has(name) && name !== (itemIndex === index ? trimmedName : item.name.trim())))],
    }));
    setServiceTypeSaving(true);
    try {
      await saveServiceTypesRecord(normalized);
      setServiceTypes(normalized);
      return true;
    } catch (requestError) {
      setServiceTypeError(requestError.message || 'Unable to save this service type.');
      return false;
    } finally {
      setServiceTypeSaving(false);
    }
  }

  function addServiceType() {
    const trimmedName = newServiceTypeName.trim();
    if (!trimmedName) return;
    if (serviceTypes.some((item) => item.name.toLowerCase() === trimmedName.toLowerCase())) {
      setServiceTypeError('A service type with that name already exists.');
      return;
    }
    const newIndex = serviceTypes.length;
    setServiceTypes((current) => [...current, {
      name: trimmedName,
      category: 'Tech',
      isTuning: false,
      triggerMultiple: false,
      triggers: [],
    }]);
    setNewServiceTypeName('');
    setShowNewServiceTypeForm(false);
    setEditingServiceType(newIndex);
    setServiceTypeError('');
  }

  async function removeServiceType(index) {
    const removedName = serviceTypes[index]?.name;
    const remaining = serviceTypes
      .filter((_, itemIndex) => itemIndex !== index)
      .map((item) => ({ ...item, triggers: (item.triggers || []).filter((name) => name !== removedName) }));
    setServiceTypeError('');
    setServiceTypeSaving(true);
    try {
      await saveServiceTypesRecord(remaining);
      setServiceTypes(remaining);
      setEditingServiceType(null);
    } catch (requestError) {
      setServiceTypeError(requestError.message || 'Unable to remove this service type.');
    } finally {
      setServiceTypeSaving(false);
    }
  }

  useEffect(() => {
    // Load once when Settings opens, instead of repeating the Gazelle API request
    // whenever a location form is opened.
    loadGazelleClients();
  }, []);

  useEffect(() => {
    function handleBridgeMessage(event) {
      const fromBridge = event.origin.endsWith('.googleusercontent.com') &&
        typeof event.data?.type === 'string' &&
        event.data.type.startsWith('gazelle-bridge-');
      if (!fromBridge) return;
      if (event.data.type === 'gazelle-bridge-result' && event.data.action === 'clients' &&
          event.data.requestId === requestIdRef.current) {
        const result = event.data.result;
        const connection = result?.allClients || result?.clients || result;
        const nodes = connection?.nodes || connection?.items || connection || [];
        const clients = Array.isArray(nodes) ? nodes.map((client) => {
          // Gazelle may return `company` as a nested PrivateCompany object, not a string.
          // Converting that object directly to a string produces "[object Object]" and
          // hides legitimate company records such as "Waltham Showroom" from search.
          // The Apps Script bridge returns the documented allClients fields and
          // a normalized display name. Do not assume undocumented GraphQL fields.
          const companyName = typeof client.companyName === 'string' ? client.companyName.trim() : '';
          const contact = client.defaultContact || {};
          const contactName = [contact.firstName, contact.lastName]
            .filter((value) => typeof value === 'string' && value.trim())
            .join(' ')
            .trim();
          const displayName = typeof client.name === 'string' ? client.name.trim() : '';
          const isOrganization = Boolean(companyName || client.kind === 'Company / institution');
          return {
            id: String(client.id || client.referenceId || ''),
            name: companyName || displayName || contactName || String(client.id || 'Unnamed client'),
            kind: isOrganization ? 'Company / institution' : 'Private client',
            detail: isOrganization && contactName && contactName !== companyName ? contactName : '',
            clientType: typeof client.clientType === 'string' ? client.clientType : '',
            searchString: [companyName, displayName, contactName].filter(Boolean).join(' '),
          };
        }).filter((client) => client.id) : [];
        // Gazelle connections can include the same client more than once; use its stable ID.
        const uniqueClients = [...new Map(clients.map((client) => [client.id, client])).values()];
        const sortedClients = uniqueClients.sort((a, b) => a.name.localeCompare(b.name));
        setGazelleClients(sortedClients);
        if (gazelleClientId) {
          const selected = sortedClients.find((client) => client.id === gazelleClientId);
          if (selected) setGazelleClientSearch(selected.name);
        }
        setClientsError(clients.length ? '' : 'Gazelle returned no client records.');
        if (!clients.length) clientsRequestStartedRef.current = false;
        setClientsLoading(false);
      } else if (event.data.type === 'gazelle-bridge-error' &&
          event.data.action === 'clients' && event.data.requestId === requestIdRef.current) {
        setClientsError(event.data.error || 'Unable to load Gazelle clients.');
        clientsRequestStartedRef.current = false;
        setClientsLoading(false);
      }
    }
    window.addEventListener('message', handleBridgeMessage);
    return () => window.removeEventListener('message', handleBridgeMessage);
  }, []);

  async function loadGazelleClients() {
    // Fetch the Gazelle client list only once during this Settings page session.
    // Location add/edit actions reuse the already-loaded list.
    if (clientsRequestStartedRef.current) return;
    clientsRequestStartedRef.current = true;
    setClientsLoading(true);
    setClientsError('');
    try {
      if (!auth.currentUser || !bridgeRef.current) throw new Error('Gazelle bridge is not available. Reload Settings and try again.');
      const idToken = await auth.currentUser.getIdToken();
      const requestId = window.crypto?.randomUUID?.() || String(Date.now());
      requestIdRef.current = requestId;
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = APPS_SCRIPT_URL;
      form.target = 'settingsGazelleBridgeFrame';
      form.hidden = true;
      [['action', 'clients'], ['requestId', requestId], ['idToken', idToken]].forEach(([field, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden'; input.name = field; input.value = value; form.appendChild(input);
      });
      document.body.appendChild(form);
      form.submit();
      form.remove();
    } catch (loadError) {
      clientsRequestStartedRef.current = false;
      setClientsError(loadError.message || 'Unable to load Gazelle clients.');
      setClientsLoading(false);
    }
  }

  function startAdd() {
    setEditingId('new');
    setName('');
    setGazelleClientId('');
    setGazelleClientSearch('');
    setError('');
  }

  function startEdit(location) {
    setEditingId(location.id);
    setName(location.name);
    setGazelleClientId(location.gazelleClientId || '');
    setGazelleClientSearch(location.gazelleClientName || '');
    setError('');
  }

  function cancelEdit() {
    setEditingId('');
    setName('');
    setGazelleClientId('');
    setGazelleClientSearch('');
  }

  const normalizedClientQuery = normalizeClientSearch(gazelleClientSearch);
  const matchingGazelleClients = normalizedClientQuery
    ? gazelleClients
      .map((client) => ({ client, searchText: getClientSearchText(client), normalizedName: normalizeClientSearch(client.name) }))
      .filter(({ searchText }) => searchText.includes(normalizedClientQuery))
      .sort((a, b) => {
        const aExact = a.normalizedName === normalizedClientQuery ? 0 : 1;
        const bExact = b.normalizedName === normalizedClientQuery ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aPrefix = a.normalizedName.startsWith(normalizedClientQuery) ? 0 : 1;
        const bPrefix = b.normalizedName.startsWith(normalizedClientQuery) ? 0 : 1;
        if (aPrefix !== bPrefix) return aPrefix - bPrefix;
        return a.client.name.localeCompare(b.client.name);
      })
      .map(({ client }) => client)
    : [];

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
        const selectedClient = gazelleClients.find((client) => client.id === gazelleClientId);
        const location = await createLocation(trimmedName, selectedClient || null);
        setLocations((current) =>
          [...current, location].sort((a, b) => a.name.localeCompare(b.name))
        );
      } else {
        const selectedClient = gazelleClients.find((client) => client.id === gazelleClientId) || (locations.find((item) => item.id === editingId)?.gazelleClientId === gazelleClientId ? { id: gazelleClientId, name: locations.find((item) => item.id === editingId)?.gazelleClientName || '' } : null);
        await updateLocation(editingId, trimmedName, selectedClient || null);

        const oldLocation = locations.find((location) => location.id === editingId);
        if (oldLocation && oldLocation.name !== trimmedName) {
          await renamePianoLocation(oldLocation.name, trimmedName);
        }

        setLocations((current) => current.map((location) =>
          location.id === editingId ? { ...location, name: trimmedName, gazelleClientId: gazelleClientId || '', gazelleClientName: gazelleClients.find((client) => client.id === gazelleClientId)?.name || '' } : location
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
      const hasRequests = await locationHasServiceRequests(location.name);

      if (hasRequests) {
        await setLocationActive(location.id, false);
        setLocations((current) => current.map((item) =>
          item.id === location.id ? { ...item, active: false } : item
        ));
        if (editingId === location.id) cancelEdit();
        return;
      }

      if (!window.confirm(`Delete the "${location.name}" location?`)) return;

      await deleteLocationRecord(location.id);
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
      await setLocationActive(location.id, true);
      setLocations((current) => current.map((item) =>
        item.id === location.id ? { ...item, active: true } : item
      ));
    } catch (requestError) {
      setError(requestError.message || 'Unable to enable the location.');
    }
  }

  return (
    <main className="app">
      <iframe ref={bridgeRef} name="settingsGazelleBridgeFrame" title="Gazelle client lookup bridge" src={`${APPS_SCRIPT_URL}?embed=1`} aria-hidden="true" tabIndex={-1} style={{ position: 'absolute', width: 1, height: 1, left: -10000, top: 0, border: 0 }} />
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


      <section className="settings-section settings-section--service-types">
        <div className="request-section-header">
          <h2>Service Types</h2>
          <p>Manage request types, team assignment, tuning status, and request triggers.</p>
        </div>
        <div className="settings-service-types-toolbar">
          <button
            type="button"
            className="submit-button"
            onClick={() => {
              setShowNewServiceTypeForm((open) => !open);
              setNewServiceTypeName('');
              setServiceTypeError('');
              setEditingServiceType(null);
            }}
          >
            {showNewServiceTypeForm ? 'Cancel new service type' : '+ New service type'}
          </button>
        </div>
        {serviceTypeError && <p className="error" role="alert">{serviceTypeError}</p>}
        {showNewServiceTypeForm && (
          <form className="settings-service-type-new-form" onSubmit={(event) => { event.preventDefault(); addServiceType(); }}>
            <div className="form-field">
              <label htmlFor="new-service-type-name">Service type name</label>
              <input
                id="new-service-type-name"
                autoFocus
                value={newServiceTypeName}
                onChange={(event) => setNewServiceTypeName(event.target.value)}
                placeholder="Enter service type"
              />
            </div>
            <div className="settings-item-actions">
              <button type="submit" className="submit-button">Add service type</button>
              <button type="button" className="clear-request-button" onClick={() => { setShowNewServiceTypeForm(false); setNewServiceTypeName(''); setServiceTypeError(''); }}>Cancel</button>
            </div>
          </form>
        )}
        <div className="settings-service-types-list">
          {serviceTypes.map((item, index) => {
            const isEditing = editingServiceType === index;
            return (
              <div className={`settings-service-type-row${isEditing ? ' settings-service-type-row--editing' : ''}`} key={item.name}>
                <div className="settings-service-type-summary">
                  <div className="settings-service-type-summary-text">
                    <strong>{item.name}</strong>
                    <span className="settings-help">{item.category || 'Other'}{item.isTuning ? ' · Tuning' : ''}{item.triggerMultiple ? ` · Creates: ${(item.triggers || []).join(', ')}` : ''}</span>
                  </div>
                  <div className="settings-item-actions">
                    <details className="request-actions-menu">
                      <summary aria-label={`More actions for ${item.name}`} title="More actions">
                        <span aria-hidden="true">⋮</span>
                      </summary>
                      <div className="request-actions-menu-items" role="group" aria-label="Service type actions">
                        <button type="button" className="request-actions-menu-item" onClick={(event) => {
                          event.currentTarget.closest('details').open = false;
                          setEditingServiceType(isEditing ? null : index);
                          setServiceTypeError('');
                        }}>{isEditing ? 'Cancel edit' : 'Edit'}</button>
                        <button type="button" className="request-actions-menu-item request-actions-menu-item--danger" onClick={(event) => {
                          event.currentTarget.closest('details').open = false;
                          removeServiceType(index);
                        }} aria-label={`Remove ${item.name}`} disabled={serviceTypeSaving}>{serviceTypeSaving ? 'Saving…' : 'Remove'}</button>
                      </div>
                    </details>
                  </div>
                </div>
                {isEditing && (
                  <form className="settings-service-type-editor" onSubmit={async (event) => { event.preventDefault(); if (await saveServiceType(index)) setEditingServiceType(null); }}>
                    <div className="form-field">
                      <label htmlFor={`service-type-name-${index}`}>Service type</label>
                      <input id={`service-type-name-${index}`} autoFocus value={item.name} onChange={(event) => updateServiceType(index, 'name', event.target.value)} />
                    </div>
                    <div className="form-field">
                      <label htmlFor={`service-type-category-${index}`}>Assigned to</label>
                      <select id={`service-type-category-${index}`} value={item.category || 'Other'} onChange={(event) => updateServiceType(index, 'category', event.target.value)}>
                        <option value="Tech">Tech</option>
                        <option value="Case">Case</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <label className="checkbox-field">
                      <input type="checkbox" checked={Boolean(item.isTuning)} onChange={(event) => updateServiceType(index, 'isTuning', event.target.checked)} />
                      <span>Tuning</span>
                    </label>
                    <label className="checkbox-field">
                      <input type="checkbox" checked={Boolean(item.triggerMultiple)} onChange={(event) => {
                        const enabled = event.target.checked;
                        updateServiceType(index, 'triggerMultiple', enabled);
                        if (!enabled) updateServiceType(index, 'triggers', []);
                      }} />
                      <span>Trigger multiple</span>
                    </label>
                    {item.triggerMultiple && (
                      <div className="form-field">
                        <label htmlFor={`service-type-triggers-${index}`}>Requests to create instead</label>
                        <select id={`service-type-triggers-${index}`} multiple value={item.triggers || []} onChange={(event) => updateServiceType(index, 'triggers', [...event.target.selectedOptions].map((option) => option.value))}>
                          {serviceTypes.filter((option) => option.name !== item.name).map((option) => <option key={option.name} value={option.name}>{option.name}</option>)}
                        </select>
                        <p className="settings-help">Selected requests are created instead of “{item.name}”. Hold Ctrl/Cmd to select multiple.</p>
                      </div>
                    )}
                    <div className="request-card-actions settings-form-actions">
                      <button type="submit" className="submit-button" disabled={serviceTypeSaving}>
                        {serviceTypeSaving ? 'Saving…' : 'Save service type'}
                      </button>
                      <button type="button" className="clear-request-button" disabled={serviceTypeSaving} onClick={() => { setEditingServiceType(null); setServiceTypeError(''); }}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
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

            <div className="form-field gazelle-client-field">
              <label htmlFor="gazelle-client">Gazelle client</label>
              <p className="settings-help gazelle-client-intro">Link this location to a private client or a company / institution in Gazelle.</p>
              <input
                id="gazelle-client"
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={Boolean(gazelleClientSearch.trim() && gazelleClients.length)}
                aria-controls="gazelle-client-options"
                placeholder="Search Gazelle clients…"
                value={gazelleClientSearch}
                onChange={(event) => {
                  setGazelleClientSearch(event.target.value);
                  setGazelleClientId('');
                  setGazelleClientMenuOpen(true);
                }}
                autoComplete="off"
                disabled={clientsLoading}
              />
              {gazelleClientMenuOpen && normalizedClientQuery && (
                <div id="gazelle-client-options" className="gazelle-client-options" role="listbox">
                  {matchingGazelleClients.slice(0, 30).map((client) => (
                    <button
                      key={client.id}
                      type="button"
                      className="gazelle-client-option"
                      role="option"
                      aria-selected={client.id === gazelleClientId}
                      onClick={() => {
                        setGazelleClientId(client.id);
                        setGazelleClientSearch(client.name);
                        setGazelleClientMenuOpen(false);
                      }}
                    >
                      <span className="gazelle-client-option-main">
                        <span className="gazelle-client-option-name">{client.name}</span>
                        <span className="gazelle-client-option-kind">{client.kind}</span>
                      </span>
                      {client.detail && <span className="gazelle-client-option-detail">{client.detail}</span>}
                    </button>
                  ))}
                  {matchingGazelleClients.length === 0 && (
                    <p className="settings-help">No matching clients.</p>
                  )}
                </div>
              )}
              <div className="settings-client-selection">
                {gazelleClientId ? (
                  <button type="button" className="clear-request-button" onClick={() => { setGazelleClientId(''); setGazelleClientSearch(''); setGazelleClientMenuOpen(false); }}>
                    Clear linked client
                  </button>
                ) : gazelleClientSearch && locations.find((item) => item.id === editingId)?.gazelleClientId ? (
                  <p className="settings-help">Select a client from the results, or clear the field to remove the existing link.</p>
                ) : (
                  <p className="settings-help">Type to search and select the Gazelle client associated with this location. {clientsLoading ? 'Loading clients…' : ''}</p>
                )}
              </div>
              {clientsError && <p className="error">{clientsError}</p>}
              {!clientsLoading && !gazelleClients.length && <button type="button" className="clear-request-button" onClick={loadGazelleClients}>Load Gazelle clients</button>}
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
                  {location.gazelleClientName && <p className="settings-help">Gazelle client: {location.gazelleClientName}</p>}
                  {location.active === false && (
                    <span className="settings-item-status">Disabled</span>
                  )}
                </div>

                <div className="settings-item-actions">
                  <details className="request-actions-menu">
                    <summary aria-label={`More actions for ${location.name}`} title="More actions">
                      <span aria-hidden="true">⋮</span>
                    </summary>
                    <div className="request-actions-menu-items" role="group" aria-label="Location actions">
                      <button type="button" className="request-actions-menu-item" onClick={(event) => {
                        event.currentTarget.closest('details').open = false;
                        startEdit(location);
                      }}>Edit</button>
                      {location.active === false ? (
                        <button type="button" className="request-actions-menu-item" onClick={(event) => {
                          event.currentTarget.closest('details').open = false;
                          enableLocation(location);
                        }}>Enable</button>
                      ) : (
                        <button type="button" className="request-actions-menu-item request-actions-menu-item--danger" onClick={(event) => {
                          event.currentTarget.closest('details').open = false;
                          deleteLocation(location);
                        }} disabled={deletingId === location.id}>{deletingId === location.id ? 'Checking...' : 'Delete'}</button>
                      )}
                    </div>
                  </details>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
