import { useEffect, useRef, useState } from 'react';
import { auth } from '../firebase';
import { APPS_SCRIPT_URL } from '../constants/appsScript';

const ALLOWED_EMAILS = new Set([
  'service@msteinert.com',
  'alexl@msteinert.com',
]);

export default function SecretGazelleRefreshPage() {
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const requestIdRef = useRef('');

  const email = auth.currentUser?.email?.trim().toLowerCase() || '';
  const authorized = auth.currentUser?.emailVerified && ALLOWED_EMAILS.has(email);

  useEffect(() => {
    if (!authorized) return undefined;

    const handleMessage = (event) => {
      const fromBridge = event.origin.endsWith('.googleusercontent.com') &&
        typeof event.data?.type === 'string' &&
        event.data.type.startsWith('gazelle-bridge-');
      if (!fromBridge || event.data.requestId !== requestIdRef.current ||
          event.data.action !== 'refreshPianos') return;

      if (event.data.type === 'gazelle-bridge-error') {
        setError(event.data.error || 'Gazelle refresh failed.');
        setStatus('');
        setRefreshing(false);
        return;
      }
      if (event.data.type !== 'gazelle-bridge-result') return;

      const result = event.data.result || {};
      setStatus(result.success
        ? `Refresh completed successfully. ${Number(result.count || 0).toLocaleString()} Gazelle piano records processed at ${new Date(result.refreshedAt || Date.now()).toLocaleString()}.`
        : 'The refresh returned without a success confirmation.');
      setError('');
      setRefreshing(false);
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [authorized]);

  async function refreshGazelleRecords() {
    if (!authorized || refreshing) return;

    setRefreshing(true);
    setStatus('');
    setError('');

    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Please sign in again before refreshing Gazelle records.');
      const idToken = await user.getIdToken();
      const requestId = window.crypto?.randomUUID?.() || String(Date.now());
      requestIdRef.current = requestId;

      const form = document.createElement('form');
      form.method = 'POST';
      form.action = APPS_SCRIPT_URL;
      form.target = 'secretGazelleRefreshBridgeFrame';
      form.hidden = true;

      [['action', 'refreshPianos'], ['requestId', requestId], ['idToken', idToken]].forEach(([name, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.appendChild(input);
      });

      document.body.appendChild(form);
      form.submit();
      form.remove();
    } catch (requestError) {
      setError(requestError.message || 'Unable to start the Gazelle refresh.');
      setRefreshing(false);
    }
  }

  if (!authorized) {
    return <main className="app"><h1>Access denied</h1><p>This page is only available to authorized service accounts.</p></main>;
  }

  return (
    <main className="app">
      <header className="page-header">
        <div>
          <h1>Kayla’s super secret page</h1>
          <p>Restricted Gazelle maintenance tools.</p>
        </div>
      </header>

      <section className="settings-section" aria-labelledby="gazelle-refresh-heading">
        <h2 id="gazelle-refresh-heading">Refresh Gazelle records</h2>
        <p>
          This refresh retrieves Gazelle piano records for clients linked to active app locations,
          then compares them with the Firestore cache and updates changed records.
        </p>
        <p className="error" role="note">
          <strong>Warning: use sparingly.</strong> Refreshing can consume a large number of Firebase
          reads while comparing cached records. Do not run it repeatedly; the scheduled refresh
          normally keeps the cache up to date.
        </p>
        <button type="button" className="gazelle-refresh-button" onClick={refreshGazelleRecords} disabled={refreshing}>
          {refreshing ? 'Refreshing Gazelle records…' : 'Refresh Gazelle records'}
        </button>
        {refreshing && <p role="status">Refresh started. This may take a few minutes. Keep this page open until it finishes.</p>}
        {status && <p role="status">{status}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <iframe title="Gazelle refresh response bridge" name="secretGazelleRefreshBridgeFrame" hidden />
    </main>
  );
}
