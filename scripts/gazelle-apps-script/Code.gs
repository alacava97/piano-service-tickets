/**
 * Gazelle OAuth + GraphQL bridge for the Piano Service Ticketing app.
 *
 * This runs as a Google Apps Script web app. It does not require Firebase
 * Cloud Functions, Google Cloud billing, or changes to the React app's env vars.
 *
 * Configure Script Properties:
 *   GAZELLE_APPLICATION_ID
 *   GAZELLE_APPLICATION_SECRET
 *   GAZELLE_REDIRECT_URI       exact deployed Apps Script /exec URL
 *   FIREBASE_WEB_API_KEY       existing Firebase web API key
 *
 * The OAuth token is stored only in Script Properties. Access to the web app
 * should be limited to your Workspace domain, where Apps Script permits it.
 */

const GAZELLE_AUTHORIZE_URL = 'https://gazelleapp.io/developer/oauth/authorize';
const GAZELLE_TOKEN_URL = 'https://gazelleapp.io/developer/oauth/token';
const GAZELLE_GRAPHQL_URL = 'https://gazelleapp.io/graphql/private';
const APP_ORIGIN = 'https://piano-service-d09e8.web.app';
const ALLOWED_EMAIL_DOMAIN = 'msteinert.com';
const TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;


/**
 * Receives same-origin-independent form POSTs from the ticketing app.
 * HtmlService runs the returned page in Google's sandbox frame, so the
 * response is sent to the app's top-level window with postMessage.
 */
function doPost(e) {
  const params = (e && e.parameter) || {};
  const requestId = String(params.requestId || '');
  const action = String(params.action || '');
  let message;

  try {
    if (!requestId || requestId.length > 200) throw new Error('Invalid request identifier.');
    const token = String(params.idToken || '');
    let result;
    if (action === 'authorize') result = beginAuthorization(token);
    else if (action === 'status') result = getConnectionStatus(token);
    else if (action === 'pianos') result = getPianos(token);
    else if (action === 'clients') result = getClients(token);
    else throw new Error('Unsupported Gazelle action.');

    message = { type: 'gazelle-bridge-result', requestId: requestId, action: action, result: result };
  } catch (error) {
    message = {
      type: 'gazelle-bridge-error',
      requestId: requestId,
      action: action,
      error: String(error && error.message || error || 'Gazelle request failed.')
    };
  }

  const payload = JSON.stringify(message).replace(/</g, '\\u003c');
  return HtmlService.createHtmlOutput(
    '<!doctype html><html><head><meta charset="utf-8"></head><body><script>' +
    'window.top.postMessage(' + payload + ',' + JSON.stringify(APP_ORIGIN) + ');' +
    '</script></body></html>'
  ).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doGet(e) {
  const params = (e && e.parameter) || {};

  if (params.code || params.error) {
    return handleOAuthCallback_(params);
  }

  if (params.embed === '1') {
    return HtmlService.createHtmlOutputFromFile('Bridge')
      .setTitle('Gazelle connection bridge')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  return HtmlService.createHtmlOutput(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="font:16px system-ui;padding:24px"><h1>Gazelle integration service</h1>' +
    '<p>This endpoint is used by the Piano Service Ticketing app. Open the app and use Gazelle API Test.</p></body></html>'
  );
}

/**
 * OAuth start is initiated by the bridge after it validates the signed-in
 * Firebase user's ID token. State is one-time and expires after 10 minutes.
 */
function beginAuthorization(firebaseIdToken) {
  requireAllowedUser_(firebaseIdToken);

  const state = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('gazelle_oauth_state_' + state, '1', 600);

  const props = PropertiesService.getScriptProperties();
  const clientId = requiredProperty_(props, 'GAZELLE_APPLICATION_ID');
  const redirectUri = requiredProperty_(props, 'GAZELLE_REDIRECT_URI');

  const query = [
    ['client_id', clientId],
    ['redirect_uri', redirectUri],
    ['response_type', 'code'],
    ['state', state],
  ].map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&');

  return { authorizationUrl: GAZELLE_AUTHORIZE_URL + '?' + query };
}

/**
 * Called by the embedded bridge via google.script.run.
 * Only returns piano data after validating a current Firebase ID token.
 */
function getPianos(firebaseIdToken) {
  requireAllowedUser_(firebaseIdToken);
  const accessToken = getGazelleAccessToken_();

  // Retry a complete snapshot if the connection's totalCount and unique IDs
  // disagree. A cursor run can become inconsistent if the underlying inventory
  // changes while pages are being read.
  const MAX_ATTEMPTS = 3;
  const PAGE_SIZE = 50;
  let lastDiagnostic = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const allPianos = [];
    let after = null;
    let totalCount = null;
    let pageCount = 0;
    const seenCursors = {};
    const rawIds = {};
    const duplicateIds = {};
    let missingIdCount = 0;

    do {
      const query = `
        query GetPianos($after: String) {
          allPianos(first: ${PAGE_SIZE}, after: $after) {
            totalCount
            pageInfo { hasNextPage endCursor }
            nodes {
              id
              referenceId
              make
              model
              serialNumber
              year
              calculatedNextService
              type
              size
              location
              status
              lifecycleState
              notes
              client {
                id
                companyName
                defaultContact { firstName lastName }
              }
            }
          }
        }
      `;
      const response = UrlFetchApp.fetch(GAZELLE_GRAPHQL_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + accessToken },
        payload: JSON.stringify({ query: query, variables: { after: after } }),
        muteHttpExceptions: true,
      });

      const status = response.getResponseCode();
      const body = response.getContentText();
      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch (error) {
        throw new Error('Gazelle returned a non-JSON piano response (HTTP ' + status + ').');
      }
      if (status < 200 || status >= 300) {
        const detail = parsed && parsed.message ? parsed.message : 'HTTP ' + status;
        throw new Error('Gazelle rejected the piano query: ' + detail);
      }
      if (parsed.errors && parsed.errors.length) {
        throw new Error('Gazelle GraphQL error: ' + parsed.errors.map((item) => item.message).join('; '));
      }

      const data = parsed.data || parsed;
      const connection = data.allPianos;
      if (!connection || !Array.isArray(connection.nodes)) {
        throw new Error('Gazelle returned an unexpected piano-list response.');
      }
      if (totalCount === null && Number.isFinite(Number(connection.totalCount))) {
        totalCount = Number(connection.totalCount);
      }

      pageCount++;
      connection.nodes.forEach(function (piano) {
        allPianos.push(piano);
        const id = piano && piano.id != null ? String(piano.id).trim() : '';
        if (!id) {
          missingIdCount++;
        } else if (rawIds[id]) {
          duplicateIds[id] = (duplicateIds[id] || 1) + 1;
        } else {
          rawIds[id] = true;
        }
      });

      const pageInfo = connection.pageInfo || {};
      if (!pageInfo.hasNextPage) break;
      const nextCursor = pageInfo.endCursor;
      if (!nextCursor || seenCursors[nextCursor]) {
        throw new Error('Gazelle piano pagination did not return a new cursor.');
      }
      seenCursors[nextCursor] = true;
      after = nextCursor;
    } while (true);

    const pianosById = new Map();
    allPianos.forEach(function (piano) {
      if (!piano || piano.id == null || String(piano.id).trim() === '') return;
      pianosById.set(String(piano.id), piano);
    });
    const pianos = Array.from(pianosById.values());
    lastDiagnostic = {
      attempt: attempt,
      expected: totalCount,
      rawRecords: allPianos.length,
      uniqueRecords: pianos.length,
      pageCount: pageCount,
      missingIdCount: missingIdCount,
      duplicateIdCount: Object.keys(duplicateIds).length,
      duplicateIdSamples: Object.keys(duplicateIds).slice(0, 10),
    };

    if (true) {
      attachLastTunedDates_(pianos, accessToken);
      return {
        allPianos: {
          totalCount: pianos.length,
          sourceTotalCount: totalCount,
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: pianos,
        },
      };
    }

    console.warn('Gazelle piano pagination count mismatch: ' + JSON.stringify(lastDiagnostic));
    if (attempt < MAX_ATTEMPTS) Utilities.sleep(400 * attempt);
  }

  throw new Error(
    'Gazelle piano list is incomplete after ' + MAX_ATTEMPTS + ' attempts. ' +
    'Expected ' + lastDiagnostic.expected + ' records; received ' + lastDiagnostic.uniqueRecords +
    ' unique records from ' + lastDiagnostic.rawRecords + ' raw records across ' +
    lastDiagnostic.pageCount + ' pages. Missing IDs: ' + lastDiagnostic.missingIdCount +
    '; duplicate IDs: ' + lastDiagnostic.duplicateIdCount +
    (lastDiagnostic.duplicateIdSamples.length ? ' (sample IDs: ' + lastDiagnostic.duplicateIdSamples.join(', ') + ')' : '') +
    '. See Apps Script execution logs for per-attempt diagnostics.'
  );
}

/**
 * Adds the most recent completed tuning date to each piano.
 * The next service due date is supplied by calculatedNextService on the piano.
 */
function attachLastTunedDates_(pianos, accessToken) {
  const pianoIds = new Set(pianos.filter((p) => p && p.id != null).map((p) => String(p.id)));
  const found = new Set();
  const latestByPiano = new Map();
  let after = null;
  const seenCursors = {};

  // Results are newest first, so the first qualifying event per piano is its latest tuning.
  while (found.size < pianoIds.size) {
    const query = `
      query GetCompletedTuningEvents($after: String) {
        allEventsBatched(first: 100, after: $after, filters: { appointmentIsTuning: true, status: [COMPLETE] }, sortBy: [START_DESC]) {
          pageInfo { hasNextPage endCursor }
          nodes {
            start
            allEventPianos { nodes { piano { id } } }
            allServiceItems { nodes { isTuning piano { id } } }
          }
        }
      }
    `;
    const response = UrlFetchApp.fetch(GAZELLE_GRAPHQL_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + accessToken },
      payload: JSON.stringify({ query: query, variables: { after: after } }),
      muteHttpExceptions: true,
    });
    const status = response.getResponseCode();
    let parsed;
    try { parsed = JSON.parse(response.getContentText()); }
    catch (error) { throw new Error('Gazelle returned a non-JSON tuning-history response (HTTP ' + status + ').'); }
    if (status < 200 || status >= 300) throw new Error('Gazelle rejected the tuning-history query (HTTP ' + status + ').');
    if (parsed.errors && parsed.errors.length) throw new Error('Gazelle GraphQL error: ' + parsed.errors.map((item) => item.message).join('; '));
    const connection = (parsed.data || parsed).allEventsBatched;
    if (!connection || !Array.isArray(connection.nodes)) throw new Error('Gazelle returned an unexpected tuning-history response.');

    connection.nodes.forEach((event) => {
      const tuningItems = (event.allServiceItems && event.allServiceItems.nodes || []).filter((item) => item && item.isTuning === true);
      if (!tuningItems.length || !event.start) return;
      const servicePianoIds = tuningItems.map((item) => item.piano && item.piano.id != null ? String(item.piano.id) : "").filter(Boolean);
      const eventPianoIds = (event.allEventPianos && event.allEventPianos.nodes || []).map((item) => item.piano && item.piano.id != null ? String(item.piano.id) : "").filter(Boolean);
      const associatedIds = servicePianoIds.length ? servicePianoIds : eventPianoIds;
      const date = String(event.start).slice(0, 10);
      associatedIds.forEach((id) => {
        if (pianoIds.has(id) && !found.has(id)) {
          latestByPiano.set(id, date);
          found.add(id);
        }
      });
    });

    const pageInfo = connection.pageInfo || {};
    if (!pageInfo.hasNextPage) break;
    const nextCursor = pageInfo.endCursor;
    if (!nextCursor || seenCursors[nextCursor]) throw new Error('Gazelle tuning-history pagination did not return a new cursor.');
    seenCursors[nextCursor] = true;
    after = nextCursor;
  }

  pianos.forEach((piano) => {
    if (piano && piano.id != null) piano.lastTuned = latestByPiano.get(String(piano.id)) || null;
  });
}

/** Retrieve Gazelle client records for location mapping. */
function getClients(firebaseIdToken) {
  requireAllowedUser_(firebaseIdToken);
  const accessToken = getGazelleAccessToken_();
  const allClients = [];
  let after = null;
  let totalCount = null;
  const seenCursors = {};

  do {
    const query = 'query GetClients($after: String) { allClients(first: 100, after: $after, sortBy: [CLIENT_NAME_ASC]) { totalCount pageInfo { hasNextPage endCursor } nodes { id companyName defaultContact { firstName lastName } } } }';
    const response = UrlFetchApp.fetch(GAZELLE_GRAPHQL_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + accessToken },
      payload: JSON.stringify({ query: query, variables: { after: after } }),
      muteHttpExceptions: true,
    });

    const status = response.getResponseCode();
    let parsed;
    try {
      parsed = JSON.parse(response.getContentText());
    } catch (error) {
      throw new Error('Gazelle returned a non-JSON client response (HTTP ' + status + ').');
    }
    if (status < 200 || status >= 300) {
      throw new Error('Gazelle rejected the client query (HTTP ' + status + ').');
    }
    if (parsed.errors && parsed.errors.length) {
      throw new Error('Gazelle GraphQL error: ' + parsed.errors.map((item) => item.message).join('; '));
    }

    const data = parsed.data || parsed;
    const connection = data.allClients;
    if (!connection || !Array.isArray(connection.nodes)) {
      throw new Error('Gazelle returned an unexpected client-list response.');
    }

    if (totalCount === null && Number.isFinite(Number(connection.totalCount))) {
      totalCount = Number(connection.totalCount);
    }
    allClients.push.apply(allClients, connection.nodes);

    const pageInfo = connection.pageInfo || {};
    if (!pageInfo.hasNextPage) break;
    const nextCursor = pageInfo.endCursor;
    if (!nextCursor || seenCursors[nextCursor]) {
      throw new Error('Gazelle client pagination did not return a new cursor.');
    }
    seenCursors[nextCursor] = true;
    after = nextCursor;
  } while (true);

  // Use only fields documented by Gazelle's Private GraphQL API. In particular,
  // do not query the UI's "type" label: it is not a field on PrivateClient and
  // an invalid selection makes the entire GraphQL request fail.
  const clientsById = new Map();
  allClients.forEach((client) => {
    if (!client || client.id == null || String(client.id).trim() === '') return;
    const contact = client.defaultContact || {};
    const contactName = [contact.firstName, contact.lastName]
      .filter((part) => typeof part === 'string' && part.trim())
      .join(' ')
      .trim();
    const companyName = typeof client.companyName === 'string' ? client.companyName.trim() : '';
    clientsById.set(String(client.id), Object.assign({}, client, {
      id: String(client.id),
      name: companyName || contactName || 'Unnamed client',
      kind: companyName ? 'Company / institution' : 'Private client',
    }));
  });
  const clients = Array.from(clientsById.values())
    .sort((a, b) => a.name.localeCompare(b.name));

  // Do not silently present a partial list as complete if Gazelle reports a
  // total count but pagination ended early.
  if (totalCount !== null && clients.length !== totalCount) {
    throw new Error('Gazelle client list is incomplete: expected ' + totalCount +
      ' records but received ' + clients.length + '. Try loading clients again.');
  }

  return {
    allClients: {
      totalCount: totalCount === null ? clients.length : totalCount,
      pageInfo: { hasNextPage: false, endCursor: null },
      nodes: clients,
    },
  };
}

function getConnectionStatus(firebaseIdToken) {
  requireAllowedUser_(firebaseIdToken);
  try {
    getGazelleAccessToken_();
    const props = PropertiesService.getScriptProperties();
    return {
      connected: true,
      expiresAt: Number(props.getProperty('GAZELLE_ACCESS_TOKEN_EXPIRES_AT') || '0') || null,
    };
  } catch (error) {
    return { connected: false, message: String(error && error.message || error) };
  }
}

function handleOAuthCallback_(params) {
  if (params.error) {
    return callbackPage_(false, 'Gazelle authorization was not completed: ' + safeText_(params.error));
  }

  const code = String(params.code || '');
  const state = String(params.state || '');
  if (!code || !state || state.length > 200) {
    return callbackPage_(false, 'The authorization response was missing required information.');
  }

  const cache = CacheService.getScriptCache();
  const cacheKey = 'gazelle_oauth_state_' + state;
  if (cache.get(cacheKey) !== '1') {
    return callbackPage_(false, 'This authorization request expired or was already used. Return to the app and try again.');
  }
  cache.remove(cacheKey);

  try {
    const props = PropertiesService.getScriptProperties();
    const response = UrlFetchApp.fetch(GAZELLE_TOKEN_URL, {
      method: 'post',
      contentType: 'application/x-www-form-urlencoded',
      payload: {
        client_id: requiredProperty_(props, 'GAZELLE_APPLICATION_ID'),
        client_secret: requiredProperty_(props, 'GAZELLE_APPLICATION_SECRET'),
        code: code,
        grant_type: 'authorization_code',
        redirect_uri: requiredProperty_(props, 'GAZELLE_REDIRECT_URI'),
      },
      muteHttpExceptions: true,
    });

    const status = response.getResponseCode();
    let tokens;
    try {
      tokens = JSON.parse(response.getContentText());
    } catch (error) {
      throw new Error('Gazelle returned a non-JSON token response (HTTP ' + status + ').');
    }

    if (status < 200 || status >= 300 || !tokens.access_token) {
      throw new Error(tokens.error_description || tokens.error || 'Token exchange failed (HTTP ' + status + ').');
    }

    const expirySeconds = Math.max(60, Number(tokens.expires_in || 2592000));
    props.setProperties({
      GAZELLE_ACCESS_TOKEN: tokens.access_token,
      GAZELLE_ACCESS_TOKEN_EXPIRES_AT: String(Date.now() + expirySeconds * 1000),
    }, false);
    if (tokens.refresh_token) {
      props.setProperty('GAZELLE_REFRESH_TOKEN', tokens.refresh_token);
    }

    return callbackPage_(true, 'Gazelle authorization succeeded. You can close this window.');
  } catch (error) {
    console.error('Gazelle OAuth token exchange failed: ' + String(error && error.message || error));
    return callbackPage_(false, 'Gazelle token exchange failed. Check the Script Properties and Gazelle app configuration, then try again.');
  }
}

function getGazelleAccessToken_() {
  const props = PropertiesService.getScriptProperties();
  const accessToken = props.getProperty('GAZELLE_ACCESS_TOKEN');
  const expiresAt = Number(props.getProperty('GAZELLE_ACCESS_TOKEN_EXPIRES_AT') || '0');
  if (accessToken && expiresAt > Date.now() + TOKEN_REFRESH_SKEW_MS) {
    return accessToken;
  }

  const refreshToken = props.getProperty('GAZELLE_REFRESH_TOKEN');
  if (!refreshToken) {
    throw new Error('Gazelle is not connected or its access token expired. Select Connect to Gazelle first.');
  }

  const response = UrlFetchApp.fetch(GAZELLE_TOKEN_URL, {
    method: 'post',
    contentType: 'application/x-www-form-urlencoded',
    payload: {
      client_id: requiredProperty_(props, 'GAZELLE_APPLICATION_ID'),
      client_secret: requiredProperty_(props, 'GAZELLE_APPLICATION_SECRET'),
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
    muteHttpExceptions: true,
  });

  const status = response.getResponseCode();
  let tokens;
  try {
    tokens = JSON.parse(response.getContentText());
  } catch (error) {
    throw new Error('Gazelle returned a non-JSON refresh response (HTTP ' + status + ').');
  }

  if (status < 200 || status >= 300 || !tokens.access_token) {
    props.deleteProperty('GAZELLE_ACCESS_TOKEN');
    props.deleteProperty('GAZELLE_ACCESS_TOKEN_EXPIRES_AT');
    throw new Error('Gazelle token refresh failed. Reconnect to Gazelle.');
  }

  const expirySeconds = Math.max(60, Number(tokens.expires_in || 2592000));
  props.setProperties({
    GAZELLE_ACCESS_TOKEN: tokens.access_token,
    GAZELLE_ACCESS_TOKEN_EXPIRES_AT: String(Date.now() + expirySeconds * 1000),
  }, false);
  if (tokens.refresh_token) {
    props.setProperty('GAZELLE_REFRESH_TOKEN', tokens.refresh_token);
  }
  return tokens.access_token;
}

/**
 * Verify the Firebase ID token server-side through Firebase Identity Toolkit.
 * The Firebase web API key is an existing public app config value, not a secret.
 */
function requireAllowedUser_(firebaseIdToken) {
  if (!firebaseIdToken || typeof firebaseIdToken !== 'string' || firebaseIdToken.length > 5000) {
    throw new Error('Sign in to the ticketing app before using Gazelle.');
  }

  const props = PropertiesService.getScriptProperties();
  const apiKey = requiredProperty_(props, 'FIREBASE_WEB_API_KEY');
  const response = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey),
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ idToken: firebaseIdToken }),
      muteHttpExceptions: true,
    }
  );

  if (response.getResponseCode() !== 200) {
    throw new Error('Your ticketing-app sign-in expired. Reload the app and try again.');
  }

  const result = JSON.parse(response.getContentText());
  const user = result.users && result.users[0];
  const email = String(user && user.email || '').trim().toLowerCase();
  if (!user || user.emailVerified !== true || !email.endsWith('@' + ALLOWED_EMAIL_DOMAIN)) {
    throw new Error('Use your verified @' + ALLOWED_EMAIL_DOMAIN + ' account to access Gazelle.');
  }
  return { uid: user.localId, email: email };
}

function requiredProperty_(props, name) {
  const value = props.getProperty(name);
  if (!value) throw new Error('Missing Apps Script property: ' + name);
  return value;
}

function callbackPage_(success, message) {
  const safeMessage = safeText_(message);
  const payload = JSON.stringify({ type: 'gazelle-oauth-result', success: success, message: safeMessage });
  return HtmlService.createHtmlOutput(
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Gazelle authorization</title></head><body style="font:16px system-ui;padding:24px">' +
    '<h1>' + (success ? 'Gazelle connected' : 'Gazelle connection failed') + '</h1>' +
    '<p>' + safeMessage + '</p>' +
    '<script>try{if(window.opener){window.opener.postMessage(' + payload + ',' + JSON.stringify(APP_ORIGIN) + ');}}catch(e){}' +
    (success ? 'setTimeout(function(){window.close();},900);' : '') +
    '</script></body></html>'
  );
}

function safeText_(value) {
  return String(value || '').replace(/[&<>"]/g, function (character) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character];
  });
}


/**
 * Manual diagnostic: inspect the fields exposed by Gazelle's PrivatePiano type.
 *
 * Run testPrivatePianoFields from the Apps Script editor while the project is
 * connected to Gazelle. Results are written to the execution log. This function
 * uses the existing stored Gazelle OAuth token and does not change Script
 * Properties or request/modify any piano records.
 */
function testPrivatePianoFields() {
  const accessToken = getGazelleAccessToken_();
  const query = `
    query InspectPrivatePianoFields {
      __type(name: "PrivatePiano") {
        name
        fields {
          name
          description
          type {
            kind
            name
            ofType {
              kind
              name
              ofType {
                kind
                name
              }
            }
          }
        }
      }
    }
  `;

  const response = UrlFetchApp.fetch(GAZELLE_GRAPHQL_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({ query: query }),
    muteHttpExceptions: true,
  });

  const status = response.getResponseCode();
  const body = response.getContentText();
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    console.log('PrivatePiano introspection returned non-JSON (HTTP ' + status + ').');
    console.log(body.slice(0, 2000));
    return;
  }

  if (status < 200 || status >= 300 || (parsed.errors && parsed.errors.length)) {
    console.log('PrivatePiano introspection failed. HTTP status: ' + status);
    console.log(JSON.stringify(parsed.errors || parsed, null, 2));
    return;
  }

  const pianoType = parsed.data && parsed.data.__type;
  if (!pianoType || !Array.isArray(pianoType.fields)) {
    console.log('Gazelle did not return PrivatePiano fields. Introspection may be disabled or the type name may differ.');
    console.log(JSON.stringify(parsed, null, 2));
    return;
  }

  const fields = pianoType.fields.map(function (field) {
    let type = field.type;
    let typeName = type.name || type.kind;
    while (type && type.ofType) {
      type = type.ofType;
      typeName = type.name || type.kind;
    }
    return {
      name: field.name,
      type: typeName,
      description: field.description || '',
    };
  });

  console.log('Fields exposed by ' + pianoType.name + ': ' + fields.length);
  console.log(JSON.stringify(fields, null, 2));

  const tuningFields = fields.filter(function (field) {
    return /tun|service|appointment|due|last|next|date|maintenance/i.test(
      field.name + ' ' + field.description
    );
  });
  console.log('Potential tuning/date/service fields:');
  console.log(JSON.stringify(tuningFields, null, 2));
}
