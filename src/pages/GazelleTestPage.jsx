import { useEffect, useRef, useState } from 'react';
import { auth } from '../firebase';

const SCRIPT_URL = 'https://script.google.com/a/macros/msteinert.com/s/AKfycbxAW9xuK9qoyFnLGimWxg8ptM0Kx7oF6PIl_MKvdCn1TUtUbNNtF5c5UbweI6AwsBXo/exec';
const APP_ORIGIN = 'https://piano-service-d09e8.web.app';

const styles = {
  page: { maxWidth: 1000, margin: '0 auto', padding: '24px 16px 48px' },
  panel: { background: 'var(--panel-bg, #fff)', border: '1px solid var(--border-color, #ddd)', borderRadius: 10, padding: 18, marginTop: 16 },
  button: { display: 'inline-block', padding: '10px 14px', borderRadius: 6, border: '1px solid #777', color: 'inherit', background: 'transparent', textDecoration: 'none', font: 'inherit', cursor: 'pointer', marginRight: 8, marginBottom: 8 },
  muted: { color: 'var(--muted-text, #666)' },
  status: { padding: 12, borderRadius: 6, background: 'var(--panel-subtle-bg, #f5f5f5)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  code: { display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 12, background: 'var(--panel-subtle-bg, #f5f5f5)', borderRadius: 6 },
};

export default function GazelleTestPage() {
  const bridgeRef = useRef(null);
  const popupRef = useRef(null);
  const pendingRef = useRef(new Map());
  const [bridgeReady, setBridgeReady] = useState(false);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('Waiting for the Apps Script bridge to load.');
  const [pianoData, setPianoData] = useState(null);
  const [showSetup, setShowSetup] = useState(false);

  useEffect(() => {
    function handleMessage(event) {
      const fromBridge =
        event.origin.endsWith('.googleusercontent.com') &&
        typeof event.data?.type === 'string' &&
        event.data.type.startsWith('gazelle-bridge-');
      if (fromBridge && event.data?.type === 'gazelle-bridge-ready') {
        setBridgeReady(true);
        setStatus('Bridge loaded. You can check the connection or authorize Gazelle.');
        return;
      }

      if (fromBridge && event.data?.type === 'gazelle-bridge-result') {
        const { requestId, action, result } = event.data;
        const pending = pendingRef.current.get(requestId);
        pendingRef.current.delete(requestId);
        if (action === 'authorize') {
          if (result?.authorizationUrl && popupRef.current && !popupRef.current.closed) {
            popupRef.current.location.href = result.authorizationUrl;
            setStatus('Gazelle authorization opened in a separate window. Complete the approval there.');
          } else {
            setStatus('The authorization window was blocked or closed. Select Connect to Gazelle and try again.');
            setBusy('');
          }
        } else if (action === 'clients') {
          setStatus('Gazelle client query succeeded.');
          setBusy('');
        } else if (action === 'pianos') {
          setPianoData(result);
          setStatus('Gazelle piano query succeeded.');
          setBusy('');
        } else if (action === 'status') {
          setStatus(result?.connected ? 'Gazelle has saved authorization. Try loading piano data.' : 'Gazelle is not connected yet. Select Connect to Gazelle.');
          setBusy('');
        }
        if (pending?.action === 'authorize' && !result?.authorizationUrl) {
          setBusy('');
        }
        return;
      }

      if (fromBridge && event.data?.type === 'gazelle-bridge-error') {
        const { action, error } = event.data;
        setStatus(error || 'Gazelle request failed.');
        setBusy('');
        pendingRef.current.delete(event.data.requestId);
        if (action === 'authorize' && popupRef.current && !popupRef.current.closed) {
          popupRef.current.close();
        }
        return;
      }

      if (popupRef.current && event.source === popupRef.current && event.data?.type === 'gazelle-oauth-result') {
        setStatus(event.data.success ? 'Gazelle authorization succeeded. Checking the connection…' : (event.data.message || 'Gazelle authorization failed.'));
        popupRef.current = null;
        setBusy('');
        if (event.data.success) {
          window.setTimeout(() => requestBridgeAction('status'), 250);
        }
      }
    }

    function requestBridgeAction(action) {
      if (!bridgeRef.current?.contentWindow || !auth.currentUser) return;
      auth.currentUser.getIdToken().then((idToken) => {
        const requestId = window.crypto?.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2);
        pendingRef.current.set(requestId, { action });

        // Apps Script HTMLService runs inside a nested Google sandbox frame.
        // A normal postMessage to iframe.contentWindow reaches the wrapper, not
        // the nested bridge. Submit a form to the iframe instead; doPost returns
        // a small HTML response that posts the result to the app's top window.
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = SCRIPT_URL;
        form.target = 'gazelleBridgeFrame';
        form.hidden = true;

        [
          ['action', action],
          ['requestId', requestId],
          ['idToken', idToken],
        ].forEach(([name, value]) => {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = name;
          input.value = value;
          form.appendChild(input);
        });

        document.body.appendChild(form);
        form.submit();
        form.remove();
        setBusy(action);
      }).catch(() => {
        setStatus('Could not confirm your ticketing-app sign-in. Reload the page and try again.');
        setBusy('');
      });
    }

    window.requestGazelleBridgeAction = requestBridgeAction;
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      delete window.requestGazelleBridgeAction;
    };
  }, []);

  function requestBridgeAction(action) {
    if (!bridgeReady) {
      setStatus('The Apps Script bridge has not loaded. Check the deployment URL and access settings below.');
      return;
    }
    if (!auth.currentUser) {
      setStatus('Sign in to the ticketing app before connecting to Gazelle.');
      return;
    }
    if (action === 'authorize') {
      const popup = window.open('about:blank', 'gazelleOAuth', 'popup=yes,width=720,height=820');
      if (!popup) {
        setStatus('Your browser blocked the authorization popup. Allow popups for the ticketing app and try again.');
        return;
      }
      popupRef.current = popup;
    }
    window.requestGazelleBridgeAction?.(action);
  }

  return (
    <main style={styles.page}>
      <h1>Gazelle API — Proof of Concept</h1>
      <p style={styles.muted}>No-billing integration using Google Apps Script as the secure backend. The React app and Firebase Hosting remain unchanged.</p>

      <iframe
        ref={bridgeRef}
        name="gazelleBridgeFrame"
        title="Gazelle Apps Script bridge"
        src={`${SCRIPT_URL}?embed=1`}
        onLoad={() => setStatus((current) => current === 'Waiting for the Apps Script bridge to load.' ? 'Apps Script frame loaded; waiting for bridge handshake.' : current)}
        onError={() => setStatus('The Apps Script iframe failed to load.')}
        aria-hidden="true"
        tabIndex={-1}
        style={{ position: 'absolute', width: 1, height: 1, left: -10000, top: 0, border: 0 }}
      />

      <section style={styles.panel}>
        <h2 style={{ marginTop: 0 }}>Connection test</h2>
        <p style={styles.muted}>The application secret and Gazelle tokens stay in Apps Script Script Properties. They are never included in the React bundle.</p>
        <button type="button" style={styles.button} disabled={!bridgeReady || Boolean(busy)} onClick={() => requestBridgeAction('authorize')}>
          {busy === 'authorize' ? 'Starting authorization…' : 'Connect to Gazelle'}
        </button>
        <button type="button" style={styles.button} disabled={!bridgeReady || Boolean(busy)} onClick={() => requestBridgeAction('status')}>
          Check connection
        </button>
        <button type="button" style={styles.button} disabled={!bridgeReady || Boolean(busy)} onClick={() => requestBridgeAction('pianos')}>
          {busy === 'pianos' ? 'Loading pianos…' : 'Retrieve first 10 pianos'}
        </button>
        <p role="status" aria-live="polite" style={styles.status}>{status}</p>
      </section>

      {pianoData && (
        <section style={styles.panel}>
          <h2 style={{ marginTop: 0 }}>Gazelle piano response</h2>
          <p style={styles.muted}>This is a read-only test of the API response. It does not create or update Firestore piano records.</p>
          <pre style={styles.code}>{JSON.stringify(pianoData, null, 2)}</pre>
        </section>
      )}

      <section style={styles.panel}>
        <button
          type="button"
          onClick={() => setShowSetup((value) => !value)}
          aria-expanded={showSetup}
          style={styles.button}
        >
          {showSetup ? 'Hide setup instructions' : 'Show setup instructions'}
        </button>
        {showSetup && (
          <div style={{ marginTop: 16 }}>
            <h2>One-time Apps Script setup</h2>
            <ol>
              <li>Open the Google Apps Script project behind the registered Apps Script callback URL.</li>
              <li>Add the repository file <code>scripts/gazelle-apps-script/Code.gs</code> to the project as <code>Code.gs</code>.</li>
              <li>Add <code>scripts/gazelle-apps-script/Bridge.html</code> as an HTML file named <code>Bridge</code>.</li>
              <li>In Project Settings → Script Properties, set the properties below. Do not put the application secret in GitHub or React code.</li>
              <li>Deploy → Manage deployments → Edit the existing web app deployment, select a new version, and deploy. Keep the same /exec URL so the registered callback stays valid.</li>
              <li>Set the web app to execute as you and allow access only to your Workspace domain if that option is available. The bridge also checks the ticketing app's Firebase ID token and verified work email.</li>
            </ol>
            <h3>Script Properties</h3>
            <pre style={styles.code}>{'GAZELLE_APPLICATION_ID = your Gazelle Application ID\nGAZELLE_APPLICATION_SECRET = your Gazelle Application Secret\nGAZELLE_REDIRECT_URI = ' + SCRIPT_URL + '\nFIREBASE_WEB_API_KEY = the existing VITE_FIREBASE_API_KEY value from GitHub repository secrets'}</pre>
            <p><strong>Important:</strong> Do not create a new Apps Script deployment unless you also update the registered callback URL and the <code>GAZELLE_REDIRECT_URI</code> property to exactly match it.</p>
            <p style={styles.muted}>The callback at <code>https://piano-service-d09e8.web.app/gazelle/callback</code> is not used by this no-billing design. Keep it registered for now, but the Apps Script /exec URL is the callback used by the backend.</p>
          </div>
        )}
      </section>

      <section style={styles.panel}>
        <h2 style={{ marginTop: 0 }}>Documentation</h2>
        <p><a href="https://gazelleapp.io/docs/graphql/private/authentication/" target="_blank" rel="noreferrer">Gazelle OAuth authentication</a></p>
        <p><a href="https://gazelleapp.io/docs/graphql/private/" target="_blank" rel="noreferrer">Gazelle private GraphQL API</a></p>
      </section>
    </main>
  );
}
