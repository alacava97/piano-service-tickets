import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { auth, db } from '../firebase';

// Reuse the large cache snapshot across page visits within the same app session.
// The scheduled Apps Script refresh is reflected on the next cache expiry.
const GAZELLE_CACHE_TTL_MS = 10 * 60 * 1000;
let gazelleCacheMemory = { loadedAt: 0, clientKey: '', rows: null, metadata: null, promise: null };

async function readGazelleCacheForClients(clientIds) {
  const uniqueIds = [...new Set(clientIds.map((id) => String(id).trim()).filter(Boolean))].sort();
  const clientKey = uniqueIds.join('|');
  if (gazelleCacheMemory.rows && gazelleCacheMemory.clientKey === clientKey &&
      Date.now() - gazelleCacheMemory.loadedAt < GAZELLE_CACHE_TTL_MS) {
    return { rows: gazelleCacheMemory.rows, metadata: gazelleCacheMemory.metadata };
  }
  if (gazelleCacheMemory.promise && gazelleCacheMemory.clientKey === clientKey) {
    return gazelleCacheMemory.promise;
  }

  // Cache documents preserve Gazelle's nested `client.id` field. Query only
  // clients linked to active app locations instead of reading every piano.
  const pianoQueries = [];
  for (let offset = 0; offset < uniqueIds.length; offset += 30) {
    const ids = uniqueIds.slice(offset, offset + 30);
    pianoQueries.push(getDocs(query(
      collection(db, 'gazellePianosCache'),
      where('client.id', 'in', ids),
    )));
  }
  const promise = Promise.all([
    Promise.all(pianoQueries),
    getDoc(doc(db, 'gazellePianoCacheMetadata', 'current')),
  ]).then(([snapshots, metadataSnapshot]) => {
    const rowsById = new Map();
    snapshots.flat().forEach((snapshot) => snapshot.docs.forEach((item) => {
      rowsById.set(item.id, { ...item.data(), id: item.id });
    }));
    const rows = [...rowsById.values()];
    const metadata = metadataSnapshot.exists() ? metadataSnapshot.data() : null;
    gazelleCacheMemory = { loadedAt: Date.now(), clientKey, rows, metadata, promise: null };
    return { rows, metadata };
  }).catch((error) => {
    if (gazelleCacheMemory.clientKey === clientKey) gazelleCacheMemory.promise = null;
    throw error;
  });
  gazelleCacheMemory = { ...gazelleCacheMemory, clientKey, promise };
  return promise;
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
  const gazelleId = firstValue(piano.id, piano.referenceId);
  return {
    id: gazelleId || firstValue(piano.serialNumber, piano.serial),
    // Preserve the source identifiers required by the service-history bridge.
    // Without these fields, a Gazelle piano selected here is mistaken for a
    // local-only piano and service history is silently skipped.
    source: 'gazelle',
    gazelleId,
    gazelleClientId: readClientId(piano),
    make: firstValue(piano.make, piano.manufacturer, piano.brand),
    model: firstValue(piano.model, piano.modelName),
    serialNumber: firstValue(piano.serialNumber, piano.serial, piano.serialNo),
    lastTuned: firstValue(piano.lastTuned, piano.calculatedLastService, piano.eventLastService, piano.manualLastService),
    nextServiceDue: firstValue(piano.nextServiceOverride, piano.calculatedNextService, piano.nextServiceDue),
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

  const activeLocations = useMemo(
    () => locations.filter((location) => location.active !== false && location.gazelleClientId),
    [locations],
  );
  const activeClientNames = useMemo(() => new Map(
    activeLocations.map((location) => [String(location.gazelleClientId), {
      clientName: location.gazelleClientName || location.name,
      locationAlias: location.name,
    }]),
  ), [activeLocations]);

  const [lastRefreshed, setLastRefreshed] = useState('');

  useEffect(() => {
    if (locationsLoading) return;
    if (!auth.currentUser) {
      setError('You must be signed in to load Gazelle pianos.');
      setLoading(false);
      return;
    }
    if (!activeClientNames.size) {
      setPianos([]);
      setLoading(false);
      return;
    }

    let disposed = false;
    const loadCache = async () => {
      try {
        const { rows, metadata } = await readGazelleCacheForClients([...activeClientNames.keys()]);
        if (disposed) return;

        setLastRefreshed(metadata?.lastSuccessfulRefresh || '');
        const activeRows = rows.filter(isActivePiano);
        const matching = activeRows.map((piano) => {
          const linkedLocation = activeClientNames.get(readClientId(piano));
          return linkedLocation
            ? { ...normalizePiano(piano, linkedLocation.clientName), locationAlias: linkedLocation.locationAlias }
            : null;
        }).filter((piano) => piano && piano.id);

        setPianos([...new Map(matching.map((piano) => [piano.id, piano])).values()]
          .sort((a, b) => a.locationAlias.localeCompare(b.locationAlias) ||
            a.make.localeCompare(b.make) || a.model.localeCompare(b.model) ||
            a.serialNumber.localeCompare(b.serialNumber)));

        if (rows.length && !activeRows.length) {
          setError('The cached Gazelle records do not include any pianos with an explicit Active status. Check the piano status field.');
        } else if (activeRows.length && !matching.length) {
          setError('Cached active pianos could not be matched to an active linked location. Check the client associations in Settings.');
        } else if (!rows.length && metadata) {
          setError('The Gazelle cache is empty even though a previous refresh was recorded. Contact the Service Team to refresh the cache.');
        } else {
          setError('');
        }
      } catch (loadError) {
        if (!disposed) setError(loadError.message || 'Unable to load cached Gazelle pianos from Firestore.');
      } finally {
        if (!disposed) setLoading(false);
      }
    };

    loadCache();
    return () => { disposed = true; };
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
    locations: [...new Set(pianos.map((piano) => piano.locationAlias).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    makes: [...new Set(pianos.map((piano) => piano.make).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    models: [...new Set(pianos.map((piano) => piano.model || piano.name).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
  }), [pianos]);

  const filteredPianos = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const results = pianos.filter((piano) => {
      const matchesSearch = !query || [piano.name, piano.make, piano.model, piano.serialNumber, piano.clientName]
        .some((value) => value.toLocaleLowerCase().includes(query));
      const matchesLocation = !locationFilter || piano.locationAlias === locationFilter;
      const matchesMake = !makeFilter || piano.make === makeFilter;
      const matchesModel = !modelFilter || (piano.model || piano.name) === modelFilter;
      return matchesSearch && matchesLocation && matchesMake && matchesModel;
    });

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
      <header className="page-header gazelle-pianos-page-header">
        <div>
          <h1>Gazelle Pianos</h1>
          <p>{filteredPianos.length} of {pianos.length} active pianos at active linked locations</p>
          {lastRefreshed && <p className="gazelle-cache-status">Last refreshed {new Date(lastRefreshed).toLocaleString()}</p>}
        </div>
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
        <details className="request-filters-dropdown gazelle-piano-filters">
          <summary className="request-filters-summary">Filters</summary>
          <div className="request-filters">
            <div className="form-field">
              <label htmlFor="gazelle-location-filter">Location</label>
              <select id="gazelle-location-filter" value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)}>
                <option value="">All locations</option>
                {filterOptions.locations.map((location) => <option key={location} value={location}>{location}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="gazelle-make-filter">Make</label>
              <select id="gazelle-make-filter" value={makeFilter} onChange={(event) => setMakeFilter(event.target.value)}>
                <option value="">All makes</option>
                {filterOptions.makes.map((make) => <option key={make} value={make}>{make}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="gazelle-model-filter">Model</label>
              <select id="gazelle-model-filter" value={modelFilter} onChange={(event) => setModelFilter(event.target.value)}>
                <option value="">All models</option>
                {filterOptions.models.map((model) => <option key={model} value={model}>{model}</option>)}
              </select>
            </div>
            {(locationFilter || makeFilter || modelFilter) && (
              <button type="button" className="clear-request-button" onClick={() => {
                setLocationFilter('');
                setMakeFilter('');
                setModelFilter('');
              }}>Clear filters</button>
            )}
          </div>
        </details>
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
      {loading && !locationsLoading && <p>Loading cached Gazelle pianos...</p>}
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
                const params = new URLSearchParams({ make: piano.make, model: piano.model || piano.name, serialNumber: piano.serialNumber, location: piano.clientName, clientId: piano.gazelleClientId || '' });
                onNavigate?.(`/gazelle-pianos/${encodeURIComponent(piano.id)}?${params.toString()}`);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  const params = new URLSearchParams({ make: piano.make, model: piano.model || piano.name, serialNumber: piano.serialNumber, location: piano.clientName, clientId: piano.gazelleClientId || '' });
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
      <aside className="gazelle-piano-list-help" aria-label="Missing piano help">
        <p>
          <strong>Don't see the piano you're looking for?</strong> It might not be in Gazelle yet.
          Contact <a href="mailto:service@msteinert.com">service@msteinert.com</a> or speak to any
          Service Team member to confirm or update the list.
        </p>
      </aside>
    </main>
  );
}
