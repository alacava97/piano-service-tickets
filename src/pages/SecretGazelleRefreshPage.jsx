import { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../firebase';
import { APPS_SCRIPT_URL } from '../constants/appsScript';

const ALLOWED_EMAILS = new Set([
  'service@msteinert.com',
  'alexl@msteinert.com',
]);
const SERVICE_EMAIL = 'service@msteinert.com';

export default function SecretGazelleRefreshPage() {
  const [refreshing, setRefreshing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [testingOAuth, setTestingOAuth] = useState(false);
  const [switchingMode, setSwitchingMode] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [connection, setConnection] = useState(null);
  const pendingRef = useRef(new Map());
  const oauthPopupRef = useRef(null);

  const email = auth.currentUser?.email?.trim().toLowerCase() || '';
  const authorized = Boolean(auth.currentUser?.emailVerified && ALLOWED_EMAILS.has(email));
  const canManageOAuth = authorized && email === SERVICE_EMAIL;

  const sendBridgeRequest = useCallback(async (action, extra = {}) => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in again before using Gazelle tools.');
    const idToken = await user.getIdToken();
    const requestId = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        pendingRef.current.delete(requestId);
        reject(new Error('The Gazelle service did not respond. Keep this page open and try again.'));
      }, 60000);
      pendingRef.current.set(requestId, {
        resolve: (value) => { window.clearTimeout(timeout); resolve(value); },
        reject: (reason) => { window.clearTimeout(timeout); reject(reason); },
        action,
      });

      const form = document.createElement('form');
      form.method = 'POST';
      form.action = APPS_SCRIPT_URL;
      form.target = 'secretGazelleBridgeFrame';
      form.hidden = true;

      [['action', action], ['requestId', requestId], ['idToken', idToken],
        ...Object.entries(extra).map(([key, value]) => [key, String(value)])].forEach(([name, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.appendChild(input);
      });

      document.body.appendChild(form);
      form.submit();
      form.remove();
    });
  }, []);

  const loadConnectionStatus = useCallback(async () => {
    if (!canManageOAuth) return;
    try {
      const result = await sendBridgeRequest('status');
      setConnection(result);
    } catch (requestError) {
      setError(requestError.message || 'Unable to check the Gazelle connection.');
    }
  }, [canManageOAuth, sendBridgeRequest]);

  useEffect(() => {
    if (!authorized) return undefined;

    const handleMessage = (event) => {
      // The bridge response is correlated by a one-time request ID. The
      // OAuth callback is accepted only from the popup opened by this page.
      if (event.data?.type === 'gazelle-oauth-result' &&
          event.source === oauthPopupRef.current) {
        oauthPopupRef.current = null;
        setConnecting(false);
        if (event.data.success) {
          setStatus('OAuth2 consent completed. Confirm the Gazelle account shown during consent was service@msteinert.com. The existing authentication remains active until you explicitly switch.');
          setError('');
          loadConnectionStatus();
        } else {
          setError(event.data.message || 'Gazelle OAuth2 authorization was not completed.');
        }
        return;
      }

      const trustedBridgeOrigin = event.origin === 'https://script.google.com' ||
        event.origin.endsWith('.googleusercontent.com');
      const fromBridge = trustedBridgeOrigin && typeof event.data?.type === 'string' &&
        event.data.type.startsWith('gazelle-bridge-');
      if (!fromBridge || !event.data.requestId) return;
      const pending = pendingRef.current.get(event.data.requestId);
      if (!pending || pending.action !== event.data.action) return;
      pendingRef.current.delete(event.data.requestId);

      if (event.data.type === 'gazelle-bridge-error') {
        pending.reject(new Error(event.data.error || 'Gazelle request failed.'));
      } else if (event.data.type === 'gazelle-bridge-result') {
        pending.resolve(event.data.result || {});
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      pendingRef.current.forEach((pending) => pending.reject(new Error('Page closed.')));
      pendingRef.current.clear();
    };
  }, [authorized, loadConnectionStatus]);

  useEffect(() => {
    if (canManageOAuth) loadConnectionStatus();
  }, [canManageOAuth, loadConnectionStatus]);

  async function connectGazelleOAuth() {
    if (!canManageOAuth || connecting) return;

    // Open synchronously from the click so mobile Safari does not block the
    // OAuth window while the Firebase token and bridge response are loading.
    const popup = window.open('about:blank', 'gazelleOAuthAuthorization', 'popup,width=620,height=760');
    if (!popup) {
      setError('Your browser blocked the authorization window. Allow pop-ups for this site and try again.');
      return;
    }

    oauthPopupRef.current = popup;
    setConnecting(true);
    setError('');
    setStatus('Preparing Gazelle authorization…');

    try {
      const result = await sendBridgeRequest('authorize');
      if (!result.authorizationUrl) throw new Error('The Gazelle service did not return an authorization URL.');
      popup.location.href = result.authorizationUrl;
      setStatus('Complete the Gazelle authorization in the new window. Make sure you are signed in to Gazelle as service@msteinert.com.');
    } catch (requestError) {
      popup.close();
      oauthPopupRef.current = null;
      setConnecting(false);
      setStatus('');
      setError(requestError.message || 'Unable to start Gazelle OAuth2 authorization.');
    }
  }

  async function testOAuthConnection() {
    if (!canManageOAuth || testingOAuth) return;
    setTestingOAuth(true);
    setError('');
    setStatus('');
    try {
      const result = await sendBridgeRequest('testOAuth');
      if (!result.success) throw new Error('Gazelle did not confirm the OAuth2 test.');
      setStatus(`OAuth2 test succeeded at ${new Date(result.testedAt || Date.now()).toLocaleString()}. The private GraphQL API responded successfully; active authentication has not changed.`);
    } catch (requestError) {
      setError(requestError.message || 'The Gazelle OAuth2 test failed.');
    } finally {
      setTestingOAuth(false);
    }
  }

  async function changeAuthenticationMode(mode) {
    if (!canManageOAuth || switchingMode) return;
    setSwitchingMode(mode);
    setError('');
    setStatus('');
    try {
      const result = await sendBridgeRequest('setAuthMode', { mode });
      setConnection(result);
      setStatus(mode === 'oauth'
        ? 'Gazelle OAuth2 is now the active authentication method.'
        : 'Legacy API-key authentication is now active.');
    } catch (requestError) {
      setError(requestError.message || 'Unable to change Gazelle authentication.');
    } finally {
      setSwitchingMode('');
    }
  }

  async function refreshGazelleRecords() {
    if (!authorized || refreshing) return;
    setRefreshing(true);
    setStatus('');
    setError('');
    try {
      const result = await sendBridgeRequest('refreshPianos');
      if (!result.success) throw new Error('The refresh did not return a success confirmation.');
      setStatus(`Refresh completed successfully. ${Number(result.count || 0).toLocaleString()} Gazelle piano records processed at ${new Date(result.refreshedAt || Date.now()).toLocaleString()}.`);
    } catch (requestError) {
      setError(requestError.message || 'Unable to refresh Gazelle records.');
    } finally {
      setRefreshing(false);
    }
  }

  if (!authorized) {
    return <main className="app"><h1>Access denied</h1><p>This page is only available to authorized service accounts.</p></main>;
  }

  const activeModeLabel = connection?.activeMode === 'oauth'
    ? 'OAuth2'
    : connection?.activeMode === 'api_key'
      ? 'API key'
      : 'Not configured';

  return (
    <main className="app">
      <header className="page-header">
        <div>
          <h1>Kayla’s super secret page</h1>
          <p>Restricted Gazelle maintenance and integration tools.</p>
        </div>
      </header>

      <section className="settings-section" aria-labelledby="gazelle-auth-heading">
        <h2 id="gazelle-auth-heading">Gazelle authentication</h2>
        <p>
          OAuth2 is prepared as an alternative authentication method. The existing API-key
          authentication remains active until you explicitly switch it here.
        </p>
        <p><strong>Active method:</strong> {activeModeLabel}</p>
        {connection?.oauthConnected
          ? <p role="status">OAuth2 consent has been completed from the service account in the ticketing app. Confirm the Gazelle consent screen showed service@msteinert.com; the bridge cannot independently identify the Gazelle account from the token response.</p>
          : <p>OAuth2 has not yet been authorized for the service integration.</p>}

        {canManageOAuth ? (
          <>
            <p>
              Before connecting, open Gazelle in this browser and sign in as
              <strong> {SERVICE_EMAIL}</strong>. The OAuth consent will use the Gazelle account
              currently signed in there.
            </p>
            <div className="settings-actions">
              <button type="button" onClick={connectGazelleOAuth} disabled={connecting}>
                {connecting ? 'Waiting for Gazelle…' : 'Authorize Gazelle with service@msteinert.com'}
              </button>
              {connection?.oauthConnected && (
                <button type="button" className="secondary" onClick={testOAuthConnection} disabled={testingOAuth}>
                  {testingOAuth ? 'Testing OAuth2…' : 'Test OAuth2 without switching'}
                </button>
              )}
              {connection?.oauthConnected && connection.activeMode !== 'oauth' && (
                <button type="button" onClick={() => changeAuthenticationMode('oauth')} disabled={Boolean(switchingMode)}>
                  {switchingMode === 'oauth' ? 'Switching…' : 'Switch active authentication to OAuth2'}
                </button>
              )}
              {connection?.legacyAvailable && connection.activeMode === 'oauth' && (
                <button type="button" className="secondary" onClick={() => changeAuthenticationMode('api_key')} disabled={Boolean(switchingMode)}>
                  {switchingMode === 'api_key' ? 'Switching…' : 'Switch back to API-key authentication'}
                </button>
              )}
            </div>
          </>
        ) : (
          <p>OAuth authorization and authentication changes can only be performed while signed in as {SERVICE_EMAIL}.</p>
        )}
      </section>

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
      </section>

      {status && <p role="status">{status}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <iframe title="Gazelle response bridge" name="secretGazelleBridgeFrame" hidden />
    </main>
  );
}
