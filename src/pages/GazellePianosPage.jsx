import { useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../firebase';

const SCRIPT_URL = 'https://script.google.com/a/macros/msteinert.com/s/AKfycbxAW9xuK9qoyFnLGimWxg8ptM0Kx7oF6PIl_MKvdCn1TUtUbNNtF5c5UbweI6AwsBXo/exec';

function unwrapPianos(result) {
  const connection = result?.allPianos || result?.pianos || result?.data?.allPianos || result?.data?.pianos || result;
  const nodes = connection?.nodes || connection?.items || connection?.edges?.map((edge) => edge?.node) || connection;
  return Array.isArray(nodes) ? nodes.filter(Boolean) : [];
}

function readClientId(piano) {
  const candidates = [
    piano.clientId,
    piano.client?.id,
    piano.client?.referenceId,
    piano.owner?.id,
    piano.ownerClient?.id,
    piano.customer?.id,
    piano.customerId,
    piano.privateClient?.id,
    piano.company?.id,
  ];
  const value = candidates.find((candidate) => candidate !== undefined && candidate !== null && String(candidate).trim());
  return value === undefined ? '' : String(value);
}

function firstValue(...values) {
  const value = values.find((item) => item !== undefined && item !== null && String(item).trim());
  return value === undefined ? '' : String(value).trim();
}

function readPianoStatus(piano) {
  return firstValue(
    piano.status?.name,
    piano.status?.label,
    piano.status,
    piano.pianoStatus?.name,
    piano.pianoStatus?.label,
    piano.pianoStatus,
    piano.state?.name,
    piano.state?.label,
    piano.state,
  );
}

function isActivePiano(piano) {
  const status = readPianoStatus(piano).toLocaleLowerCase();
  if (status) return status === 'active';

  const activeFlag = piano.isActive ?? piano.active;
  if (typeof activeFlag === 'boolean') return activeFlag;
  if (typeof activeFlag === 'string') return activeFlag.trim().toLocaleLowerCase() === 'true';

  // Never show a piano as active when Gazelle did not provide a status.
  return false;
}

function normalizePiano(piano, clientName) {
  return {
    id: firstValue(piano.id, piano.referenceId, piano.serialNumber, piano.serial),
    make: firstValue(piano.make, piano.manufacturer, piano.brand),
    model: firstValue(piano.model, piano.modelName),
    serialNumber: firstValue(piano.serialNumber, piano.serial, piano.serialNo),
    name: firstValue(piano.name, piano.displayName),
    status: readPianoStatus(piano) || (piano.isActive === true || piano.active === true ? 'Active' : 'Unknown'),
    clientName,
    raw: piano,
  };
}

export default function GazellePianosPage({ locations = [], locationsLoading = false }) {
  const [pianos, setPianos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [diagnostics, setDiagnostics] = useState(null);
  const requestIdRef = useRef('');
  const startedRef = useRef(false);

  const activeLocations = useMemo(
    () => locations.filter((location) => location.active !== false && location.gazelleClientId),
    [locations],
  );
  const activeClientNames = useMemo(() => new Map(
    activeLocations.map((location) => [String(location.gazelleClientId), location.gazelleClientName || location.name]),
  ), [activeLocations]);

  useEffect(() => {
    if (locationsLoading || startedRef.current) return;
    if (!auth.currentUser) {
      setError('You must be signed in to load Gazelle pianos.');
      setLoading(false);
      return;
    }
    if (!activeClientNames.size) {
      setPianos([]);
      setLoading(false);
      startedRef.current = true;
      return;
    }

    let disposed = false;
    const handleMessage = (event) => {
      const fromBridge = event.origin.endsWith('.googleusercontent.com') &&
        typeof event.data?.type === 'string' &&
        event.data.type.startsWith('gazelle-bridge-');
      if (!fromBridge || event.data.requestId !== requestIdRef.current || event.data.action !== 'pianos') return;

      if (event.data.type === 'gazelle-bridge-error') {
        if (!disposed) {
          setError(event.data.error || 'Unable to load pianos from Gazelle.');
          setLoading(false);
        }
        return;
      }
      if (event.data.type !== 'gazelle-bridge-result') return;

      const rows = unwrapPianos(event.data.result);
      const activeRows = rows.filter(isActivePiano);
      const matching = activeRows
        .map((piano) => {
          const clientId = readClientId(piano);
          const clientName = activeClientNames.get(clientId);
          return clientName ? normalizePiano(piano, clientName) : null;
        })
        .filter((piano) => piano && piano.id);

      if (!disposed) {
        setDiagnostics({
          returnedCount: rows.length,
          activeCount: activeRows.length,
          inactiveOrUnknownCount: rows.length - activeRows.length,
          responseKeys: event.data.result && typeof event.data.result === 'object' ? Object.keys(event.data.result) : [],
          sample: rows.slice(0, 10).map((piano) => ({
            pianoKeys: Object.keys(piano || {}),
            status: readPianoStatus(piano) || null,
            isActive: piano.isActive ?? null,
            active: piano.active ?? null,
            consideredActive: isActivePiano(piano),
            id: firstValue(piano.id, piano.referenceId, piano.serialNumber, piano.serial),
            serialNumber: firstValue(piano.serialNumber, piano.serial, piano.serialNo),
            clientId: piano.clientId ?? null,
            client: piano.client ?? null,
            owner: piano.owner ?? null,
            ownerClient: piano.ownerClient ?? null,
            customer: piano.customer ?? null,
            customerId: piano.customerId ?? null,
            privateClient: piano.privateClient ?? null,
            company: piano.company ?? null,
          })),
        });
        setPianos([...new Map(matching.map((piano) => [piano.id, piano])).values()]
          .sort((a, b) => a.clientName.localeCompare(b.clientName) ||
            a.make.localeCompare(b.make) || a.model.localeCompare(b.model) ||
            a.serialNumber.localeCompare(b.serialNumber)));
        if (rows.length && !activeRows.length) {
          setError('Gazelle returned piano records, but none included an explicit Active status. Check the piano status field requested by the Apps Script query.');
        } else if (activeRows.length && !matching.length) {
          setError('Gazelle returned active piano records, but none could be matched to an active linked location. The client association fields in the response need to be checked.');
        } else {
          setError('');
        }
        setLoading(false);
      }
    };

    window.addEventListener('message', handleMessage);
    const requestId = window.crypto?.randomUUID?.() || String(Date.now());
    requestIdRef.current = requestId;
    const run = async () => {
      try {
        const idToken = await auth.currentUser.getIdToken();
        if (disposed) return;
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = SCRIPT_URL;
        form.target = 'gazellePianosBridgeFrame';
        form.hidden = true;
        [['action', 'pianos'], ['requestId', requestId], ['idToken', idToken]].forEach(([field, value]) => {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = field;
          input.value = value;
          form.appendChild(input);
        });
        document.body.appendChild(form);
        form.submit();
        form.remove();
      } catch (requestError) {
        if (!disposed) {
          setError(requestError.message || 'Unable to request Gazelle pianos.');
          setLoading(false);
        }
      }
    };
    run();

    return () => {
      disposed = true;
      window.removeEventListener('message', handleMessage);
    };
  }, [activeClientNames, locationsLoading]);

  const filteredPianos = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return pianos;
    return pianos.filter((piano) =>
      [piano.name, piano.make, piano.model, piano.serialNumber, piano.clientName]
        .some((value) => value.toLocaleLowerCase().includes(query)));
  }, [pianos, search]);

  return (
    <main className="app">
      <header className="page-header">
        <h1>Gazelle Pianos</h1>
        <p>{filteredPianos.length} of {pianos.length} active pianos at active linked locations</p>
      </header>

      <section className="gazelle-active-clients" aria-labelledby="gazelle-active-clients-heading">
        <h2 id="gazelle-active-clients-heading">Active linked clients</h2>
        <p>{activeLocations.length} active locations linked to {activeClientNames.size} unique Gazelle clients</p>
        {activeLocations.length === 0 ? (
          <p>No active locations have a Gazelle client linked in Settings.</p>
        ) : (
          <div className="gazelle-piano-list">
            {activeLocations
              .slice()
              .sort((a, b) => String(a.gazelleClientName || a.name || '').localeCompare(String(b.gazelleClientName || b.name || '')))
              .map((location) => (
                <article className="piano-card" key={location.id}>
                  <div className="piano-card-details">
                    <div><span>Gazelle Client</span><strong>{location.gazelleClientName || '(name not saved)'}</strong></div>
                    <div><span>Client ID</span><strong>{location.gazelleClientId}</strong></div>
                    <div><span>Location</span><strong>{location.name || '—'}</strong></div>
                    <div><span>Status</span><strong>{location.active === false ? 'Inactive' : 'Active'}</strong></div>
                  </div>
                </article>
              ))}
          </div>
        )}
      </section>

      <div className="piano-record-actions">
        <div className="piano-search">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by piano, serial number, or client..."
            aria-label="Search Gazelle pianos"
          />
        </div>
      </div>

      {locationsLoading && <p>Loading locations...</p>}
      {!locationsLoading && activeClientNames.size === 0 && (
        <p>No active locations are linked to Gazelle clients yet. Link a client and ensure the location is active in Settings.</p>
      )}
      {loading && !locationsLoading && <p>Loading Gazelle pianos...</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {diagnostics && error && (
        <details className="settings-section gazelle-piano-diagnostics">
          <summary>Gazelle response diagnostics</summary>
          <p>Records returned by the Apps Script bridge: <strong>{diagnostics.returnedCount}</strong></p>
          <p>Records explicitly marked active: <strong>{diagnostics.activeCount}</strong></p>
          <p>Inactive or missing an explicit active status: <strong>{diagnostics.inactiveOrUnknownCount}</strong></p>
          <p>Top-level response fields: <code>{diagnostics.responseKeys.join(', ') || '(none)'}</code></p>
          <p>First {diagnostics.sample.length} record(s), showing available field names and possible client associations:</p>
          <pre>{JSON.stringify(diagnostics.sample, null, 2)}</pre>
        </details>
      )}
      {!loading && !error && activeClientNames.size > 0 && pianos.length === 0 && (
        <p>No Gazelle pianos were found for clients linked to active locations.</p>
      )}
      {!loading && !error && pianos.length > 0 && filteredPianos.length === 0 && (
        <p>No pianos match your search.</p>
      )}

      {!loading && filteredPianos.length > 0 && (
        <div className="gazelle-piano-list">
          {filteredPianos.map((piano) => (
            <article className="piano-card" key={piano.id}>
              <div className="piano-card-details">
                <div><span>Make</span><strong>{piano.make || '—'}</strong></div>
                <div><span>Model</span><strong>{piano.model || piano.name || '—'}</strong></div>
                <div><span>Serial Number</span><strong>{piano.serialNumber || '—'}</strong></div>
                <div><span>Client / Location</span><strong>{piano.clientName}</strong></div>
              </div>
            </article>
          ))}
        </div>
      )}
      <iframe title="Gazelle pianos data bridge" name="gazellePianosBridgeFrame" hidden />
    </main>
  );
}
