import { useCallback, useEffect, useState } from 'react';
import { auth } from '../firebase';

const API_BASE = import.meta.env.DEV
  ? 'https://piano-service-d09e8.web.app/api/gazelle'
  : '/api/gazelle';
const PRODUCTION_ORIGIN = 'https://piano-service-d09e8.web.app';

const styles = {
  page: { maxWidth: 1200, margin: '0 auto', padding: '24px 16px 48px' },
  panel: { background: 'var(--panel-bg, #fff)', border: '1px solid var(--border-color, #ddd)', borderRadius: 10, padding: 18, marginTop: 16 },
  button: { padding: '10px 14px', borderRadius: 6, border: '1px solid #777', cursor: 'pointer', font: 'inherit' },
  tableWrap: { overflowX: 'auto', marginTop: 16 },
  table: { width: '100%', borderCollapse: 'collapse', minWidth: 700 },
  th: { textAlign: 'left', padding: '10px 12px', borderBottom: '2px solid #ddd', whiteSpace: 'nowrap' },
  td: { textAlign: 'left', padding: '10px 12px', borderBottom: '1px solid #e5e5e5', verticalAlign: 'top' },
  muted: { color: 'var(--muted-text, #666)' },
};

function display(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return value.name ?? value.label ?? JSON.stringify(value);
  return String(value);
}

async function apiRequest(path, options = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Your app session has expired. Sign in again and retry.');
  const idToken = await user.getIdToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : { error: 'The Gazelle API returned an unexpected response. The backend may not have been deployed yet.' };
  if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
  return data;
}

export default function GazelleTestPage() {
  const [connected, setConnected] = useState(false);
  const [pianos, setPianos] = useState([]);
  const [totalCount, setTotalCount] = useState(null);
  const [pageInfo, setPageInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const [rawResponse, setRawResponse] = useState(null);

  const checkStatus = useCallback(async () => {
    try {
      const data = await apiRequest('/status');
      setConnected(Boolean(data.connected));
      setError('');
    } catch (err) {
      setError(err.message || 'Could not check Gazelle connection status.');
    }
  }, []);

  const loadPianos = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/pianos');
      setRawResponse(data);
      if (data.errors?.length) throw new Error(data.errors.map((item) => item.message).join('; '));
      const result = data.data?.allPianos ?? data.allPianos;
      if (!result) throw new Error('Gazelle returned no allPianos result. Check API access and GraphQL field permissions.');
      setPianos(result.nodes ?? []);
      setTotalCount(result.totalCount ?? null);
      setPageInfo(result.pageInfo ?? null);
      setConnected(true);
    } catch (err) {
      setError(err.message || 'Could not retrieve piano records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkStatus();
    const onMessage = (event) => {
      if (event.origin !== PRODUCTION_ORIGIN || event.data?.type !== 'gazelle-connected') return;
      setConnected(true);
      checkStatus().then(() => loadPianos());
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [checkStatus, loadPianos]);

  async function connect() {
    setError('');
    setConnecting(true);
    // Open synchronously from the click so popup blockers do not prevent OAuth.
    const popup = window.open('about:blank', 'gazelle-oauth', 'width=620,height=760');
    if (!popup) {
      setConnecting(false);
      setError('The authorization window was blocked. Allow pop-ups for this site and try again.');
      return;
    }
    popup.document.title = 'Connecting to Gazelle';
    popup.document.body.innerHTML = '<p style="font:16px sans-serif;padding:24px">Preparing secure Gazelle authorization…</p>';
    try {
      const data = await apiRequest('/authorize', {
        method: 'POST',
        body: JSON.stringify({ origin: window.location.origin }),
      });
      if (!data.authorizationUrl) throw new Error('The server did not return a Gazelle authorization URL.');
      popup.location.href = data.authorizationUrl;
    } catch (err) {
      popup.close();
      setError(err.message || 'Could not start Gazelle authorization.');
    } finally {
      setConnecting(false);
    }
  }

  return (
    <main style={styles.page}>
      <h1>Gazelle API — Proof of Concept</h1>
      <p style={styles.muted}>Read-only integration test. Authorization and API requests run through Firebase Functions; Gazelle credentials and tokens stay server-side. No Gazelle records or ticketing Firestore records are changed.</p>

      <section style={styles.panel}>
        <h2 style={{ marginTop: 0 }}>Connection</h2>
        <p>Status: <strong>{connected ? 'Connected' : 'Not connected'}</strong></p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button style={styles.button} type="button" onClick={connect} disabled={connecting}>
            {connecting ? 'Opening Gazelle…' : 'Connect to Gazelle'}
          </button>
          <button style={styles.button} type="button" onClick={loadPianos} disabled={loading || !connected}>
            {loading ? 'Loading pianos…' : 'Retrieve piano records'}
          </button>
          <button style={styles.button} type="button" onClick={checkStatus}>Refresh status</button>
        </div>
      </section>

      {error && <section style={{ ...styles.panel, borderColor: '#c33' }} role="alert"><strong>Request error</strong><p>{error}</p></section>}

      <section style={styles.panel}>
        <h2 style={{ marginTop: 0 }}>Piano records {pianos.length > 0 ? `(${pianos.length} returned)` : ''}</h2>
        {totalCount !== null && <p style={styles.muted}>Total records reported by Gazelle: {totalCount}. This proof of concept requests the first 10 records only.</p>}
        {!loading && pianos.length === 0 && <p style={styles.muted}>No records loaded yet. Connect to Gazelle, then retrieve records.</p>}
        {pianos.length > 0 && (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead><tr>{['Reference ID', 'Make', 'Model', 'Serial number', 'Year', 'Type', 'Size', 'Location', 'Status'].map((label) => <th style={styles.th} key={label}>{label}</th>)}</tr></thead>
              <tbody>{pianos.map((piano, index) => (
                <tr key={piano.id ?? index}>
                  <td style={styles.td}>{display(piano.referenceId)}</td>
                  <td style={styles.td}>{display(piano.make)}</td>
                  <td style={styles.td}>{display(piano.model)}</td>
                  <td style={styles.td}>{display(piano.serialNumber)}</td>
                  <td style={styles.td}>{display(piano.year)}</td>
                  <td style={styles.td}>{display(piano.type)}</td>
                  <td style={styles.td}>{display(piano.size)}</td>
                  <td style={styles.td}>{display(piano.location)}</td>
                  <td style={styles.td}>{display(piano.status ?? piano.lifecycleState)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {pageInfo && <p style={styles.muted}>Has next page: {pageInfo.hasNextPage ? 'Yes' : 'No'}{pageInfo.endCursor ? ` · Cursor: ${pageInfo.endCursor}` : ''}</p>}
      </section>

      {rawResponse && <details style={styles.panel}><summary style={{ cursor: 'pointer' }}>Raw API response (debug)</summary><pre style={{ overflowX: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(rawResponse, null, 2)}</pre></details>}
    </main>
  );
}
