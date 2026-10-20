import { createHash, randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';

initializeApp();

const db = getFirestore();

function cookieValue(req, name) {
  const header = req.get('cookie') || '';
  const entry = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!entry) return null;
  try { return decodeURIComponent(entry.slice(name.length + 1)); } catch { return null; }
}
const gazelleSecret = defineSecret('GAZELLE_APPLICATION_SECRET');
const clientId = 'bEBeIfUTNkIux1wKbAND2VKFfQBZYqgZIruIFJ15BD4';
const appOrigin = 'https://piano-service-d09e8.web.app';
const callbackUrl = `${appOrigin}/gazelle/callback`;
const tokenUrl = 'https://gazelleapp.io/developer/oauth/token';
const authorizeUrl = 'https://gazelleapp.io/developer/oauth/authorize';

function sendJson(res, status, body) {
  res.status(status).set('Cache-Control', 'no-store').json(body);
}

async function authenticatedUid(req) {
  const header = req.get('authorization') || '';
  const match = header.match(/^Bearer (.+)$/i);
  if (!match) return null;

  try {
    const decoded = await getAuth().verifyIdToken(match[1]);
    const email = String(decoded.email || '').trim().toLowerCase();
    if (!decoded.email_verified || !email.endsWith('@msteinert.com')) return null;
    return decoded.uid;
  } catch {
    return null;
  }
}

async function exchangeCode(code) {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: gazelleSecret.value(),
    code,
    grant_type: 'authorization_code',
    redirect_uri: callbackUrl,
  });
  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `Gazelle token exchange failed (HTTP ${response.status}).`);
  }
  return data;
}

export const gazelleApi = onRequest(
  { region: 'us-central1', secrets: [gazelleSecret], cors: [appOrigin, 'https://localhost:5173'], timeoutSeconds: 60 },
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const path = req.path.replace(/^\/(?:api\/gazelle|gazelle)/, '').replace(/\/+$/, '') || '/';

    if (req.method === 'GET' && path === '/callback') {
      const code = String(req.query.code || '');
      const state = String(req.query.state || '');
      const oauthError = String(req.query.error || '');
      if (oauthError) {
        res.status(400).type('html').send('<!doctype html><title>Gazelle connection failed</title><h1>Gazelle authorization failed</h1><p>Return to the Gazelle API Test page and try again.</p>');
        return;
      }
      if (!code || !state || state.length > 200) {
        res.status(400).type('html').send('<!doctype html><title>Invalid Gazelle callback</title><h1>Invalid authorization response</h1><p>Return to the Gazelle API Test page and try again.</p>');
        return;
      }

      try {
        const stateRef = db.collection('gazelleOAuthStates').doc(createHash('sha256').update(state).digest('hex'));
        const stateSnapshot = await stateRef.get();
        if (!stateSnapshot.exists) {
          res.status(400).type('html').send('<!doctype html><title>Expired Gazelle request</title><h1>Authorization request expired</h1><p>Close this window and start again from the app.</p>');
          return;
        }
        const stateData = stateSnapshot.data();
        const createdAt = stateData.createdAt?.toMillis?.() ?? 0;
        await stateRef.delete();
        if (!createdAt || Date.now() - createdAt > 10 * 60 * 1000) {
          res.status(400).type('html').send('<!doctype html><title>Expired Gazelle request</title><h1>Authorization request expired</h1><p>Close this window and start again from the app.</p>');
          return;
        }

        const tokens = await exchangeCode(code);
        const messageOrigin = stateData.clientOrigin === 'https://localhost:5173' ? 'https://localhost:5173' : appOrigin;
        const maxAge = tokens.expires_in ? Math.max(60, Number(tokens.expires_in)) : 3600;
        res.append('Set-Cookie', `gazelle_access_token=${encodeURIComponent(tokens.access_token)}; Max-Age=${maxAge}; Path=/api/gazelle; Secure; HttpOnly; SameSite=Lax`);
        res.status(200).type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>Gazelle connected</title></head><body><h1>Gazelle connected</h1><p>Authorization succeeded. Return to the Gazelle API Test tab.</p><script>if(window.opener){window.opener.postMessage({type:'gazelle-connected'},'${messageOrigin}');}setTimeout(()=>window.close(),900);</script></body></html>`);
      } catch (error) {
        console.error('Gazelle OAuth callback failed:', error);
        res.status(502).type('html').send('<!doctype html><title>Gazelle connection failed</title><h1>Gazelle connection failed</h1><p>The token exchange did not complete. Return to the app and review the connection status.</p>');
      }
      return;
    }

    if (!['GET', 'POST'].includes(req.method)) {
      sendJson(res, 405, { error: 'Method not allowed.' });
      return;
    }

    const uid = await authenticatedUid(req);
    if (!uid) {
      sendJson(res, 401, { error: 'Sign in with your verified work account to use the Gazelle integration.' });
      return;
    }

    if (path === '/authorize' && req.method === 'POST') {
      const state = randomBytes(32).toString('hex');
      const stateHash = createHash('sha256').update(state).digest('hex');
      const requestedOrigin = String(req.body?.origin || '');
      const clientOrigin = [appOrigin, 'https://localhost:5173'].includes(requestedOrigin) ? requestedOrigin : appOrigin;
      await db.collection('gazelleOAuthStates').doc(stateHash).set({
        uid,
        clientOrigin,
        createdAt: FieldValue.serverTimestamp(),
      });
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: callbackUrl,
        response_type: 'code',
        state,
      });
      sendJson(res, 200, { authorizationUrl: `${authorizeUrl}?${params.toString()}` });
      return;
    }

    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed.' });
      return;
    }

    if (path === '/status') {
      const accessToken = cookieValue(req, 'gazelle_access_token');
      sendJson(res, 200, { connected: Boolean(accessToken) });
      return;
    }

    if (path === '/pianos') {
      const accessToken = cookieValue(req, 'gazelle_access_token');
      if (!accessToken) {
        sendJson(res, 401, { error: 'Gazelle is not connected. Use Connect to Gazelle first.' });
        return;
      }

      try {
        const response = await fetch('https://gazelleapp.io/graphql/private', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            query: `query GetPianos {
              allPianos(first: 10) {
                totalCount
                pageInfo { hasNextPage endCursor }
                nodes {
                  id referenceId make model serialNumber year type size
                  location status lifecycleState notes
                }
              }
            }`,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          sendJson(res, response.status, { error: 'Gazelle rejected the piano request.', details: data });
          return;
        }
        sendJson(res, 200, data);
      } catch (error) {
        console.error('Gazelle piano query failed:', error);
        sendJson(res, 502, { error: 'Could not retrieve piano records from Gazelle.' });
      }
      return;
    }

    sendJson(res, 404, { error: 'Unknown Gazelle API route.' });
  },
);
