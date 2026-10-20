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
    lastTuned: firstValue(piano.lastTuned),
    nextServiceDue: firstValue(piano.calculatedNextService, piano.nextServiceDue),
    name: firstValue(piano.name, piano.displayName),
    status: readPianoStatus(piano) || (piano.isActive === true || piano.active === true ? 'Active' : 'Unknown'),
    clientName,
    raw: piano,
  };
}

export default function GazellePianosPage({ locations = [], locationsLoading = false, onNavigate }) {
  const [pianos, setPianos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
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

  const [locationFilter, setLocationFilter] = useState('');
  const [makeFilter, setMakeFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [sortBy, setSortBy] = useState('');
  const [sortDirection, setSortDirection] = useState('');

  const cycleSort = (field) => {
    if (sortBy !== field) {
      setSortBy(field);
      setSortDirection('asc');
    } else if (sortDirection === 'asc') {
      setSortDirection('desc');
    } else if (sortDirection === 'desc') {
      setSortBy('');
      setSortDirection('');
    } else {
      setSortDirection('asc');
    }
  };

  const filterOptions = useMemo(() => ({
    locations: [...new Set(pianos.map((piano) => piano.clientName).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    makes: [...new Set(pianos.map((piano) => piano.make).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    models: [...new Set(pianos.map((piano) => piano.model || piano.name).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
  }), [pianos]);

  const filteredPianos = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const results = pianos.filter((piano) => {
      const matchesSearch = !query || [piano.name, piano.make, piano.model, piano.serialNumber, piano.clientName]
        .some((value) => value.toLocaleLowerCase().includes(query));
      const matchesLocation = !locationFilter || piano.clientName === locationFilter;
      const matchesMake = !makeFilter || piano.make === makeFilter;
      const matchesModel = !modelFilter || (piano.model || piano.name) === modelFilter;
      return matchesSearch && matchesLocation && matchesMake && matchesModel;
    });

    const dateValue = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : '';
    if (sortBy && sortDirection) {
      const dateValue = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : '';
      results.sort((a, b) => {
        const aDate = dateValue(a[sortBy]);
        const bDate = dateValue(b[sortBy]);
        // Keep records without a date at the end in either sort order.
        if (!aDate && !bDate) return 0;
        if (!aDate) return 1;
        if (!bDate) return -1;
        const comparison = aDate.localeCompare(bDate);
        return sortDirection === 'asc' ? comparison : -comparison;
      });
    }
    return results;
  }, [pianos, search, locationFilter, makeFilter, modelFilter, sortBy, sortDirection]);

  return (
    <main className="app">
      <header className="page-header">
        <h1>Gazelle Pianos</h1>
        <p>{filteredPianos.length} of {pianos.length} active pianos at active linked locations</p>
      </header>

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
        <div className="gazelle-piano-filters">
          <label>
            <span>Filter by location</span>
            <select value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)}>
              <option value="">All locations</option>
              {filterOptions.locations.map((location) => <option key={location} value={location}>{location}</option>)}
            </select>
          </label>
          <label>
            <span>Filter by make</span>
            <select value={makeFilter} onChange={(event) => setMakeFilter(event.target.value)}>
              <option value="">All makes</option>
              {filterOptions.makes.map((make) => <option key={make} value={make}>{make}</option>)}
            </select>
          </label>
          <label>
            <span>Filter by model</span>
            <select value={modelFilter} onChange={(event) => setModelFilter(event.target.value)}>
              <option value="">All models</option>
              {filterOptions.models.map((model) => <option key={model} value={model}>{model}</option>)}
            </select>
          </label>
        </div>
        <div className="gazelle-piano-sort" role="group" aria-label="Sort pianos">
          <span>Sort by</span>
          <button type="button" className={sortBy === 'nextServiceDue' ? 'active' : ''} aria-pressed={sortBy === 'nextServiceDue'} onClick={() => cycleSort('nextServiceDue')}>Next service due{sortBy === 'nextServiceDue' && sortDirection ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}</button>
          <button type="button" className={sortBy === 'lastTuned' ? 'active' : ''} aria-pressed={sortBy === 'lastTuned'} onClick={() => cycleSort('lastTuned')}>Last tuned{sortBy === 'lastTuned' && sortDirection ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}</button>
        </div>
      </div>

      {locationsLoading && <p>Loading locations...</p>}
      {!locationsLoading && activeClientNames.size === 0 && (
        <p>No active locations are linked to Gazelle clients yet. Link a client and ensure the location is active in Settings.</p>
      )}
      {loading && !locationsLoading && <p>Loading Gazelle pianos...</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && activeClientNames.size > 0 && pianos.length === 0 && (
        <p>No Gazelle pianos were found for clients linked to active locations.</p>
      )}
      {!loading && !error && pianos.length > 0 && filteredPianos.length === 0 && (
        <p>No pianos match the current search and filters.</p>
      )}

      {!loading && filteredPianos.length > 0 && (
        <div className="gazelle-piano-list">
          {filteredPianos.map((piano) => (
            <article className="piano-card piano-card-clickable" key={piano.id} role="link" tabIndex={0}
              onClick={() => {
                const params = new URLSearchParams({ make: piano.make, model: piano.model || piano.name, serialNumber: piano.serialNumber, location: piano.clientName });
                onNavigate?.(`/gazelle-pianos/${encodeURIComponent(piano.id)}?${params.toString()}`);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  const params = new URLSearchParams({ make: piano.make, model: piano.model || piano.name, serialNumber: piano.serialNumber, location: piano.clientName });
                  onNavigate?.(`/gazelle-pianos/${encodeURIComponent(piano.id)}?${params.toString()}`);
                }
              }}> 
              <div className="piano-card-details">
                <div><span>Make</span><strong>{piano.make || '—'}</strong></div>
                <div><span>Model</span><strong>{piano.model || piano.name || '—'}</strong></div>
                <div><span>Serial Number</span><strong>{piano.serialNumber || '—'}</strong></div>
                <div><span>Last tuned</span><strong>{piano.lastTuned || '—'}</strong></div>
                <div><span>Next service due</span><strong>{piano.nextServiceDue || '—'}</strong></div>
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
