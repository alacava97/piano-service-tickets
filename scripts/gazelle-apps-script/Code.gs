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
    else if (action === 'setAuthMode') result = setGazelleAuthMode_(token, params.mode);
    else if (action === 'testOAuth') result = testGazelleOAuth_(token);
    else if (action === 'pianos') result = getPianos(token);
    else if (action === 'refreshPianos') result = refreshGazellePianos(token);
    else if (action === 'clients') result = getClients(token);
    else if (action === 'notifyServiceRequest') result = notifyServiceRequestAction_(token, params.notification);
    else if (action === 'logServiceHistory') result = logGazelleServiceHistoryAction_(token, params.serviceHistory);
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


/**
 * Authenticated entry point for service-request activity emails.
 * Recipients are further restricted to the Workspace domain in Messaging.gs.
 */
function notifyServiceRequestAction_(firebaseIdToken, serializedNotification) {
  requireAllowedUser_(firebaseIdToken);
  if (!serializedNotification || String(serializedNotification).length > 30000) {
    throw new Error('Missing or oversized service-request notification.');
  }
  let notification;
  try {
    notification = JSON.parse(serializedNotification);
  } catch (error) {
    throw new Error('Invalid service-request notification payload.');
  }
  return notifyServiceRequestActivity_(notification);
}


/**
 * Writes service history to Gazelle when a ticket for a Gazelle piano is cleared.
 * This intentionally does not complete or create an appointment in Gazelle.
 */
function logGazelleServiceHistoryAction_(firebaseIdToken, serializedHistory) {
  requireAllowedUser_(firebaseIdToken);
  if (!serializedHistory || String(serializedHistory).length > 30000) {
    throw new Error('Missing or oversized Gazelle service-history payload.');
  }

  let history;
  try {
    history = JSON.parse(serializedHistory);
  } catch (error) {
    throw new Error('Invalid Gazelle service-history payload.');
  }

  const operationId = String(history.operationId || '').trim();
  const clientId = String(history.clientId || '').trim();
  const pianoId = String(history.pianoId || '').trim();
  const notes = String(history.notes || '').trim();
  const serviceDate = String(history.serviceDate || '').trim();
  const isTuning = history.isTuning === true;

  if (!operationId || operationId.length > 1000) {
    throw new Error('A stable operation ID is required for Gazelle service history.');
  }
  if (!clientId || !pianoId || !notes) {
    throw new Error('Gazelle service history requires a client ID, piano ID, and service notes.');
  }
  if (clientId.indexOf('/') >= 0 || pianoId.indexOf('/') >= 0) {
    throw new Error('Gazelle returned an invalid client or piano ID.');
  }
  if (notes.length > 10000) {
    throw new Error('Gazelle service-history notes exceed the supported length.');
  }
  if (isTuning && !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
    throw new Error('A valid service date is required to update the last-tuned date.');
  }

  const props = PropertiesService.getScriptProperties();
  const digest = Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, operationId)
  ).replace(/=+$/g, '');
  const stateKey = 'gazelle_history_' + digest;
  const accessToken = getGazelleAccessToken_();
  const lock = LockService.getScriptLock();
  let state;

  // Atomically claim the operation. A pending operation is deliberately not
  // retried automatically: Gazelle may have accepted its mutation even if the
  // bridge lost the response. This favors avoiding duplicate history entries.
  lock.waitLock(10000);
  try {
    state = props.getProperty(stateKey);
    if (state) {
      const saved = JSON.parse(state);
      if (saved.status === 'completed') {
        // A work-log sync can happen before the request is cleared. If that
        // earlier operation recorded history but did not update the tuning
        // date, reuse its saved state and retry only the date mutation.
        if (isTuning && saved.result && saved.result.lastTunedUpdated !== true) {
          state = {
            status: 'history_logged',
            operationId: operationId,
            clientId: clientId,
            pianoId: pianoId,
            serviceDate: serviceDate,
            isTuning: true,
          };
        } else {
          return Object.assign({}, saved.result, { alreadyProcessed: true });
        }
      }
      if (saved.status === 'pending') {
        throw new Error(
          'This service-history operation has an uncertain prior result. It was not retried to avoid a duplicate Gazelle entry. Check the piano history before resetting the operation.'
        );
      }
      // A previous call confirmed the history write but stopped before finishing
      // the last-tuned update. Resume only that update, never create the log again.
      if (state.status !== 'history_logged') {
        throw new Error('Unknown Gazelle service-history operation state; manual review is required.');
      }
    } else {
      props.setProperty(stateKey, JSON.stringify({
        status: 'pending',
        operationId: operationId,
        startedAt: new Date().toISOString(),
      }));
    }
  } finally {
    lock.releaseLock();
  }

  if (!state) {
    const logQuery = `
      mutation CreateClientLog($clientId: String!, $pianoId: String, $input: PrivateClientLogInput!) {
        createClientLog(clientId: $clientId, pianoId: $pianoId, input: $input) {
          __typename
        }
      }
    `;
    // If this call throws after the request reached Gazelle, leave the operation
    // pending. A retry will require inspection instead of blindly duplicating it.
    executeGazelleMutation_(logQuery, {
      clientId: clientId,
      pianoId: pianoId,
      input: { comment: notes },
    }, accessToken, 'createClientLog');

    lock.waitLock(10000);
    try {
      props.setProperty(stateKey, JSON.stringify({
        status: 'history_logged',
        operationId: operationId,
        clientId: clientId,
        pianoId: pianoId,
        serviceDate: serviceDate,
        isTuning: isTuning,
        historyLoggedAt: new Date().toISOString(),
      }));
    } finally {
      lock.releaseLock();
    }
  }

  let lastTunedUpdated = false;
  let warning = '';
  if (isTuning) {
    const pianoMutation = `
      mutation UpdatePianoLastService($id: String!, $input: PrivatePianoInput!) {
        updatePiano(id: $id, input: $input) {
          __typename
        }
      }
    `;
    try {
      // UpdatePianoPayload does not expose piano fields. Confirm the mutation,
      // then read the piano separately to verify the persisted date.
      executeGazelleMutation_(pianoMutation, {
        id: pianoId,
        input: { manualLastService: serviceDate + 'T12:00:00.000Z' },
      }, accessToken, 'updatePiano');

      const verifyQuery = `
        query VerifyPianoLastService($id: String!) {
          piano(id: $id) {
            id
            manualLastService
          }
        }
      `;
      const verifiedPiano = executeGazelleMutation_(verifyQuery, {
        id: pianoId,
      }, accessToken, 'piano');
      const savedDate = String(verifiedPiano && verifiedPiano.manualLastService || '');
      if (!savedDate || savedDate.slice(0, 10) !== serviceDate) {
        throw new Error(
          'Gazelle did not persist the requested last-tuned date. ' +
          'Requested ' + serviceDate + '; Gazelle returned ' + (savedDate || 'no date') + '.'
        );
      }
      lastTunedUpdated = true;
      try {
        updateGazellePianoCacheLastTuned_(pianoId, serviceDate);
      } catch (cacheError) {
        warning = 'Gazelle was updated, but the ticketing app cache could not be refreshed: ' +
          String(cacheError && cacheError.message || cacheError);
      }
    } catch (error) {
      // The history log succeeded. Preserve that success and report the date
      // update as a partial failure; do not recreate the history entry on retry.
      warning = String(error && error.message || error);
    }
  }

  const result = {
    success: true,
    historyLogged: true,
    lastTunedUpdated: lastTunedUpdated,
    serviceDate: isTuning ? serviceDate : null,
    warning: warning,
  };
  lock.waitLock(10000);
  try {
    props.setProperty(stateKey, JSON.stringify({
      status: 'completed',
      operationId: operationId,
      result: result,
      completedAt: new Date().toISOString(),
    }));
  } finally {
    lock.releaseLock();
  }
  return result;
}

/** Update the cached piano's visible last-tuned date without refetching all pianos. */
function updateGazellePianoCacheLastTuned_(pianoId, serviceDate) {
  const projectId = requiredProperty_(PropertiesService.getScriptProperties(), 'FIRESTORE_PROJECT_ID');
  const resourceBase = 'projects/' + projectId + '/databases/(default)/documents';
  const base = 'https://firestore.googleapis.com/v1/' + resourceBase;
  const now = new Date().toISOString();
  firestoreCommitWrites_(base, [{
    update: {
      name: resourceBase + '/gazellePianosCache/' + pianoId,
      fields: firestoreEncodeFields_({
        manualLastService: serviceDate + 'T12:00:00.000Z',
        lastTuned: serviceDate,
        cacheUpdatedAt: now,
      }),
    },
    updateMask: { fieldPaths: ['manualLastService', 'lastTuned', 'cacheUpdatedAt'] },
  }]);
}

/** Run one authenticated Gazelle GraphQL mutation and surface schema/API errors. */
function executeGazelleMutation_(query, variables, accessToken, operationName) {
  const response = UrlFetchApp.fetch(GAZELLE_GRAPHQL_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({ query: query, variables: variables }),
    muteHttpExceptions: true,
  });

  const status = response.getResponseCode();
  let parsed;
  try {
    parsed = JSON.parse(response.getContentText());
  } catch (error) {
    throw new Error('Gazelle returned a non-JSON ' + operationName + ' response (HTTP ' + status + ').');
  }
  if (status < 200 || status >= 300) {
    throw new Error('Gazelle rejected ' + operationName + ' (HTTP ' + status + ').');
  }
  if (parsed.errors && parsed.errors.length) {
    throw new Error('Gazelle ' + operationName + ' failed: ' +
      parsed.errors.map(function (item) { return item.message; }).join('; '));
  }

  const data = parsed.data || parsed;
  if (!data || !Object.prototype.hasOwnProperty.call(data, operationName) || data[operationName] == null) {
    throw new Error('Gazelle did not confirm ' + operationName + ' succeeded.');
  }
  return data[operationName];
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
  const appUser = requireAllowedUser_(firebaseIdToken);
  if (appUser.email !== 'service@msteinert.com') {
    throw new Error('Only service@msteinert.com can authorize the Gazelle integration.');
  }

  const state = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('gazelle_oauth_state_' + state, appUser.email, 600);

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
  const linkedClientIds = getLinkedGazelleClientIds_();
  if (!linkedClientIds.length) {
    return { allPianos: { totalCount: 0, sourceTotalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } };
  }
  const cached = readGazellePianoCache_(linkedClientIds);
  if (cached && cached.allPianos && cached.allPianos.nodes.length) return cached;

  // Bootstrap only the linked-client cache; never list the full Firestore cache.
  const snapshot = fetchPianosFromGazelle_(linkedClientIds);
  writeGazellePianoCache_(snapshot.allPianos.nodes, snapshot.allPianos.sourceTotalCount, linkedClientIds);
  return snapshot;
}

function fetchPianosFromGazelle_(linkedClientIds) {
  const accessToken = getGazelleAccessToken_();
  const clientIds = [...new Set((linkedClientIds || []).map(function (id) {
    return String(id || '').trim();
  }).filter(Boolean))];
  if (!clientIds.length) {
    return { allPianos: { totalCount: 0, sourceTotalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } };
  }

  // Query each linked client separately. Filtering in GraphQL means we never
  // paginate through unrelated clients' piano records.
  const pianosById = new Map();
  let sourceTotalCount = 0;

  clientIds.forEach(function (clientId) {
    let after = null;
    let clientTotalCount = null;
    let rawCount = 0;
    let missingIdCount = 0;
    const seenCursors = {};

    do {
      const query = `
        query GetClientPianos($clientId: String!, $after: String) {
          allPianos(first: 50, after: $after, filters: { clientId: $clientId }) {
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
              manualLastService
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
        payload: JSON.stringify({ query: query, variables: { clientId: clientId, after: after } }),
        muteHttpExceptions: true,
      });

      const status = response.getResponseCode();
      let parsed;
      try {
        parsed = JSON.parse(response.getContentText());
      } catch (error) {
        throw new Error('Gazelle returned a non-JSON piano response for client ' + clientId + ' (HTTP ' + status + ').');
      }
      if (status < 200 || status >= 300) {
        throw new Error('Gazelle rejected the piano query for client ' + clientId + ' (HTTP ' + status + ').');
      }
      if (parsed.errors && parsed.errors.length) {
        throw new Error('Gazelle GraphQL error for client ' + clientId + ': ' +
          parsed.errors.map(function (item) { return item.message; }).join('; '));
      }

      const connection = (parsed.data || parsed).allPianos;
      if (!connection || !Array.isArray(connection.nodes)) {
        throw new Error('Gazelle returned an unexpected piano-list response for client ' + clientId + '.');
      }
      if (clientTotalCount === null && Number.isFinite(Number(connection.totalCount))) {
        clientTotalCount = Number(connection.totalCount);
      }

      connection.nodes.forEach(function (piano) {
        rawCount++;
        const id = piano && piano.id != null ? String(piano.id).trim() : '';
        if (!id) {
          missingIdCount++;
          return;
        }
        const returnedClientId = String(piano.client && piano.client.id || '');
        if (returnedClientId && returnedClientId !== clientId) {
          throw new Error('Gazelle returned a piano outside the requested client filter.');
        }
        pianosById.set(id, piano);
      });

      const pageInfo = connection.pageInfo || {};
      if (!pageInfo.hasNextPage) break;
      const nextCursor = pageInfo.endCursor;
      if (!nextCursor || seenCursors[nextCursor]) {
        throw new Error('Gazelle piano pagination did not return a new cursor for client ' + clientId + '.');
      }
      seenCursors[nextCursor] = true;
      after = nextCursor;
    } while (true);

    if (missingIdCount) {
      throw new Error('Gazelle returned ' + missingIdCount + ' piano records without IDs for client ' + clientId + '; cache was not updated.');
    }
    if (clientTotalCount !== null && rawCount !== clientTotalCount) {
      throw new Error('Gazelle piano list for client ' + clientId + ' is incomplete: expected ' +
        clientTotalCount + ' records but received ' + rawCount + '. Cache was not updated.');
    }
    sourceTotalCount += clientTotalCount === null ? rawCount : clientTotalCount;
    console.log('Fetched ' + rawCount + ' piano records for linked Gazelle client ' + clientId + '.');
  });

  const relevantPianos = Array.from(pianosById.values()).filter(function (piano) {
    return piano && piano.client && clientIds.indexOf(String(piano.client.id || '')) !== -1;
  });
  // Service-history enrichment is expensive; only fetch it for pianos used by
  // active app locations.
  attachLastTunedDates_(relevantPianos, accessToken);
  return {
    allPianos: {
      totalCount: relevantPianos.length,
      sourceTotalCount: sourceTotalCount,
      pageInfo: { hasNextPage: false, endCursor: null },
      nodes: relevantPianos,
    },
  };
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
    if (!piano || piano.id == null) return;
    const eventDate = latestByPiano.get(String(piano.id)) || '';
    const manualDate = piano.manualLastService ? String(piano.manualLastService).slice(0, 10) : '';
    // Reflect the most recent of Gazelle's completed tuning events and its
    // manually recorded last-service date in the ticketing app's piano list.
    piano.lastTuned = [eventDate, manualDate].filter(Boolean).sort().pop() || null;
  });
}


/**
 * Refresh the Firestore cache after validating the signed-in app user.
 * The existing cache is not touched until Gazelle retrieval is complete.
 */
function refreshGazellePianos(firebaseIdToken) {
  requireAllowedUser_(firebaseIdToken);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    throw new Error('A Gazelle piano refresh is already running. Please wait and try again.');
  }
  try {
    const linkedClientIds = getLinkedGazelleClientIds_();
    if (!linkedClientIds.length) {
      return { success: true, count: 0, refreshedAt: new Date().toISOString(), message: 'No active app locations are linked to Gazelle clients.' };
    }
    const snapshot = fetchPianosFromGazelle_(linkedClientIds);
    const nodes = snapshot.allPianos.nodes;
    writeGazellePianoCache_(nodes, snapshot.allPianos.sourceTotalCount, linkedClientIds);
    return {
      success: true,
      count: nodes.length,
      refreshedAt: new Date().toISOString(),
    };
  } finally {
    lock.releaseLock();
  }
}

/** Scheduled trigger entry point. Install once with installDailyGazelleRefresh(). */
function refreshGazellePianosScheduled() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.warn('Skipping scheduled Gazelle refresh because another refresh is running.');
    return;
  }
  try {
    const linkedClientIds = getLinkedGazelleClientIds_();
    if (!linkedClientIds.length) {
      console.log('Skipping Gazelle cache refresh: no active app locations are linked to Gazelle clients.');
      return;
    }
    const snapshot = fetchPianosFromGazelle_(linkedClientIds);
    writeGazellePianoCache_(snapshot.allPianos.nodes, snapshot.allPianos.sourceTotalCount, linkedClientIds);
    console.log('Gazelle piano cache refreshed: ' + snapshot.allPianos.nodes.length + ' linked-client records.');
  } finally {
    lock.releaseLock();
  }
}

/** Run manually once from the Apps Script editor to install the daily trigger. */
function installDailyGazelleRefresh() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'refreshGazellePianosScheduled') {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  ScriptApp.newTrigger('refreshGazellePianosScheduled')
    .timeBased()
    .everyDays(1)
    .atHour(3)
    .create();
}

/** Store each piano under its stable Gazelle ID using Firestore REST batch commits. */
function writeGazellePianoCache_(pianos, sourceTotalCount, linkedClientIds) {
  if (!Array.isArray(pianos) || !pianos.length) {
    throw new Error('Gazelle returned no piano records; the existing cache was left unchanged.');
  }
  if (sourceTotalCount !== null && sourceTotalCount !== undefined && Number(sourceTotalCount) < pianos.length) {
    throw new Error('Refusing to cache an invalid Gazelle snapshot: more unique records than Gazelle reported.');
  }

  const projectId = requiredProperty_(PropertiesService.getScriptProperties(), 'FIRESTORE_PROJECT_ID');
  const resourceBase = 'projects/' + projectId + '/databases/(default)/documents';
  const base = 'https://firestore.googleapis.com/v1/' + resourceBase;
  const collectionName = 'gazellePianosCache';
  const now = new Date().toISOString();
  const desiredIds = {};
  const writes = [];
  // Listing documents already returns their fields. Reuse that response to
  // avoid rewriting thousands of unchanged piano records on every refresh.
  const existingDocuments = Array.isArray(linkedClientIds)
    ? firestoreQueryDocumentsByClientIds_(base, collectionName, linkedClientIds)
    : firestoreListDocuments_(base, collectionName);
  const existingById = {};
  existingDocuments.forEach(function (document) { existingById[document.id] = document.data; });

  pianos.forEach(function (piano) {
    const id = String(piano && piano.id != null ? piano.id : '').trim();
    if (!id || id.indexOf('/') >= 0) throw new Error('Gazelle returned a piano with an invalid document ID.');
    if (desiredIds[id]) return;
    desiredIds[id] = true;
    const fields = Object.assign({}, piano, {
      cacheUpdatedAt: now,
      source: 'gazelle',
    });
    const comparable = Object.assign({}, fields);
    delete comparable.cacheUpdatedAt;
    const existingComparable = existingById[id] ? Object.assign({}, existingById[id]) : null;
    if (existingComparable) delete existingComparable.cacheUpdatedAt;

    if (!existingComparable || stableJson_(comparable) !== stableJson_(existingComparable)) {
      writes.push({
        update: {
          name: resourceBase + '/' + collectionName + '/' + id,
          fields: firestoreEncodeFields_(fields),
        },
      });
    }
  });

  if (Object.keys(desiredIds).length !== pianos.length) {
    throw new Error('Gazelle returned duplicate piano IDs; the existing cache was left unchanged.');
  }

  for (let i = 0; i < writes.length; i += 400) {
    firestoreCommitWrites_(base, writes.slice(i, i + 400));
  }

  const staleWrites = existingDocuments.filter(function (document) {
    return !desiredIds[document.id];
  }).map(function (document) {
    return { delete: resourceBase + '/' + collectionName + '/' + document.id };
  });
  for (let i = 0; i < staleWrites.length; i += 400) {
    firestoreCommitWrites_(base, staleWrites.slice(i, i + 400));
  }

  firestoreCommitWrites_(base, [{
    update: {
      name: resourceBase + '/gazellePianoCacheMetadata/current',
      fields: firestoreEncodeFields_({
        lastSuccessfulRefresh: now,
        pianoCount: pianos.length,
        sourceTotalCount: sourceTotalCount == null ? pianos.length : Number(sourceTotalCount),
        status: 'success',
      }),
    },
  }]);
}

function readGazellePianoCache_(linkedClientIds) {
  const projectId = requiredProperty_(PropertiesService.getScriptProperties(), 'FIRESTORE_PROJECT_ID');
  const base = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
    '/databases/(default)/documents';
  const documents = firestoreQueryDocumentsByClientIds_(base, 'gazellePianosCache', linkedClientIds || []);
  const nodes = documents.map(function (document) {
    return Object.assign({}, document.data, { id: document.data.id || document.id });
  });
  if (!nodes.length) return null;
  return {
    allPianos: {
      totalCount: nodes.length,
      sourceTotalCount: nodes.length,
      pageInfo: { hasNextPage: false, endCursor: null },
      nodes: nodes,
    },
  };
}

/**
 * Read the distinct Gazelle client IDs linked to active app locations.
 * Location records are a small app-owned collection; piano records are never
 * scanned to determine which clients are in scope.
 */
function getLinkedGazelleClientIds_() {
  const projectId = requiredProperty_(PropertiesService.getScriptProperties(), 'FIRESTORE_PROJECT_ID');
  const base = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
    '/databases/(default)/documents';
  const locations = firestoreListDocuments_(base, 'locations');
  const ids = new Set();
  locations.forEach(function (location) {
    const data = location.data || {};
    if (data.active === false) return;
    const clientId = String(data.gazelleClientId || '').trim();
    if (clientId) ids.add(clientId);
  });
  return Array.from(ids);
}

/**
 * Query only cached piano documents whose nested client.id is in the supplied
 * list. Firestore's IN operator supports up to 30 values per query.
 */
function firestoreQueryDocumentsByClientIds_(base, collectionName, clientIds) {
  const ids = [...new Set((clientIds || []).map(function (id) {
    return String(id || '').trim();
  }).filter(Boolean))];
  const documentsByName = new Map();

  for (let offset = 0; offset < ids.length; offset += 30) {
    const batch = ids.slice(offset, offset + 30);
    const query = {
      structuredQuery: {
        from: [{ collectionId: collectionName }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'client.id' },
            op: 'IN',
            value: { arrayValue: { values: batch.map(function (id) { return { stringValue: id }; }) } },
          },
        },
      },
    };
    const response = firestoreFetch_(base + ':runQuery', 'post', query);
    const results = JSON.parse(response.getContentText()) || [];
    results.forEach(function (result) {
      const document = result.document;
      if (!document || !document.name) return;
      documentsByName.set(document.name, {
        id: document.name.split('/').pop(),
        data: firestoreDecodeFields_(document.fields || {}),
      });
    });
  }
  return Array.from(documentsByName.values());
}

function firestoreListDocuments_(base, collectionName) {
  const documents = [];
  let pageToken = '';
  do {
    const url = base + '/' + collectionName + '?pageSize=1000' +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    const response = firestoreFetch_(url, 'get');
    const result = JSON.parse(response.getContentText());
    (result.documents || []).forEach(function (document) {
      documents.push({
        id: document.name.split('/').pop(),
        data: firestoreDecodeFields_(document.fields || {}),
      });
    });
    pageToken = result.nextPageToken || '';
  } while (pageToken);
  return documents;
}

// Stable object-key ordering makes comparisons independent of JSON key order.
function stableJson_(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson_).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).filter(function (key) {
      return value[key] !== undefined;
    }).sort().map(function (key) {
      return JSON.stringify(key) + ':' + stableJson_(value[key]);
    }).join(',') + '}';
  }
  return JSON.stringify(value);
}

function firestoreCommitWrites_(base, writes) {
  if (!writes.length) return;
  const response = firestoreFetch_(base + ':commit', 'post', { writes: writes });
  const result = JSON.parse(response.getContentText());
  if (result.writeResults && result.writeResults.length !== writes.length) {
    throw new Error('Firestore did not confirm every write in a batch.');
  }
}

function firestoreFetch_(url, method, payload) {
  const options = {
    method: method,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  };
  if (payload !== undefined) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(payload);
  }
  const response = UrlFetchApp.fetch(url, options);
  const status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    const detail = response.getContentText().slice(0, 500);
    throw new Error('Firestore API request failed (HTTP ' + status + '): ' + detail);
  }
  return response;
}

function firestoreEncodeFields_(object) {
  const fields = {};
  Object.keys(object || {}).forEach(function (key) {
    if (object[key] !== undefined) fields[key] = firestoreEncodeValue_(object[key]);
  });
  return fields;
}

function firestoreEncodeValue_(value) {
  if (value === null) return { nullValue: null };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(firestoreEncodeValue_) } };
  }
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'object') return { mapValue: { fields: firestoreEncodeFields_(value) } };
  return { stringValue: String(value) };
}

function firestoreDecodeFields_(fields) {
  const result = {};
  Object.keys(fields || {}).forEach(function (key) {
    result[key] = firestoreDecodeValue_(fields[key]);
  });
  return result;
}

function firestoreDecodeValue_(value) {
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(firestoreDecodeValue_);
  if ('mapValue' in value) return firestoreDecodeFields_(value.mapValue.fields || {});
  return null;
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
  const appUser = requireAllowedUser_(firebaseIdToken);
  const props = PropertiesService.getScriptProperties();
  const legacyAvailable = Boolean(props.getProperty('GAZELLE_API_KEY') ||
    props.getProperty('GAZELLE_API_TOKEN') || props.getProperty('GAZELLE_API_SECRET'));
  const oauthConnected = Boolean(
    props.getProperty('GAZELLE_OAUTH_INITIATED_BY') === 'service@msteinert.com' &&
    props.getProperty('GAZELLE_REFRESH_TOKEN')
  );
  const configuredMode = String(props.getProperty('GAZELLE_AUTH_MODE') || 'auto').toLowerCase();
  const activeMode = configuredMode === 'auto'
    ? (legacyAvailable ? 'api_key' : (oauthConnected ? 'oauth' : 'unconfigured'))
    : configuredMode;
  return {
    connected: activeMode === 'api_key' ? legacyAvailable : (activeMode === 'oauth' && oauthConnected),
    activeMode: activeMode,
    legacyAvailable: legacyAvailable,
    oauthConnected: oauthConnected,
    oauthExpiresAt: Number(props.getProperty('GAZELLE_ACCESS_TOKEN_EXPIRES_AT') || '0') || null,
    oauthAuthorizedBy: oauthConnected ? 'service@msteinert.com' : null,
    signedInAs: appUser.email,
  };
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
  const initiatingUser = cache.get(cacheKey);
  if (initiatingUser !== 'service@msteinert.com') {
    return callbackPage_(false, 'This authorization request was not initiated by service@msteinert.com, has expired, or was already used. Return to Kayla’s super secret page and try again.');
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
    if (!tokens.refresh_token) {
      throw new Error('Gazelle did not return a refresh token. The existing authentication has been left unchanged; contact Gazelle before switching.');
    }

    const expirySeconds = Math.max(60, Number(tokens.expires_in || 2592000));
    props.setProperties({
      GAZELLE_ACCESS_TOKEN: tokens.access_token,
      GAZELLE_ACCESS_TOKEN_EXPIRES_AT: String(Date.now() + expirySeconds * 1000),
      GAZELLE_REFRESH_TOKEN: tokens.refresh_token,
      GAZELLE_OAUTH_INITIATED_BY: 'service@msteinert.com',
      GAZELLE_OAUTH_CONNECTED_AT: new Date().toISOString(),
    }, false);

    return callbackPage_(true, 'Gazelle OAuth2 authorization succeeded for the service integration. You can close this window.');
  } catch (error) {
    console.error('Gazelle OAuth token exchange failed: ' + String(error && error.message || error));
    return callbackPage_(false, 'Gazelle token exchange failed. Check the Script Properties and Gazelle app configuration, then try again.');
  }
}

/**
 * Authentication selector. The default is deliberately non-disruptive:
 * use the legacy API key when configured; otherwise use an existing OAuth
 * connection. Set GAZELLE_AUTH_MODE to "api_key" or "oauth" to pin the mode.
 * Both credentials are sent using the existing Bearer authorization header.
 */
function getGazelleAccessToken_() {
  const props = PropertiesService.getScriptProperties();
  const mode = String(props.getProperty('GAZELLE_AUTH_MODE') || 'auto').toLowerCase();
  const legacyKey = props.getProperty('GAZELLE_API_KEY') ||
    props.getProperty('GAZELLE_API_TOKEN') ||
    props.getProperty('GAZELLE_API_SECRET');

  if (mode === 'api_key') {
    if (!legacyKey) throw new Error('Legacy Gazelle API-key authentication was selected, but GAZELLE_API_KEY is not configured.');
    return legacyKey;
  }
  if (mode === 'oauth') return getGazelleOAuthAccessToken_();
  if (mode !== 'auto') throw new Error('Invalid GAZELLE_AUTH_MODE. Use auto, api_key, or oauth.');

  // Preserve the current API-key path until an administrator explicitly
  // switches to OAuth2. If no legacy key is configured, an existing OAuth
  // connection remains usable (important for already-migrated deployments).
  if (legacyKey) return legacyKey;
  return getGazelleOAuthAccessToken_();
}

/** Return or refresh the OAuth2 access token without changing the active mode. */
function getGazelleOAuthAccessToken_() {
  const props = PropertiesService.getScriptProperties();
  const accessToken = props.getProperty('GAZELLE_ACCESS_TOKEN');
  const expiresAt = Number(props.getProperty('GAZELLE_ACCESS_TOKEN_EXPIRES_AT') || '0');
  if (accessToken && expiresAt > Date.now() + TOKEN_REFRESH_SKEW_MS) return accessToken;

  const refreshToken = props.getProperty('GAZELLE_REFRESH_TOKEN');
  if (!refreshToken) {
    throw new Error('Gazelle OAuth2 is not connected or its refresh token is missing. Authorize it from Kayla’s super secret page.');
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
    throw new Error('Gazelle OAuth2 token refresh failed. Reauthorize from Kayla’s super secret page.');
  }

  const expirySeconds = Math.max(60, Number(tokens.expires_in || 2592000));
  props.setProperties({
    GAZELLE_ACCESS_TOKEN: tokens.access_token,
    GAZELLE_ACCESS_TOKEN_EXPIRES_AT: String(Date.now() + expirySeconds * 1000),
  }, false);
  if (tokens.refresh_token) props.setProperty('GAZELLE_REFRESH_TOKEN', tokens.refresh_token);
  return tokens.access_token;
}

/**
 * Exercise the OAuth credential against the private GraphQL API without
 * changing the active authentication mode or touching Firestore.
 */
function testGazelleOAuth_(firebaseIdToken) {
  const appUser = requireAllowedUser_(firebaseIdToken);
  if (appUser.email !== 'service@msteinert.com') {
    throw new Error('Only service@msteinert.com can test the Gazelle OAuth2 connection.');
  }

  const accessToken = getGazelleOAuthAccessToken_();
  const query = 'query GazelleOAuthSmokeTest { allClients(first: 1) { totalCount } }';
  const response = UrlFetchApp.fetch(GAZELLE_GRAPHQL_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({ query: query }),
    muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  let parsed;
  try {
    parsed = JSON.parse(response.getContentText());
  } catch (error) {
    throw new Error('Gazelle returned a non-JSON OAuth2 test response (HTTP ' + status + ').');
  }
  if (status < 200 || status >= 300) {
    throw new Error('Gazelle rejected the OAuth2 test (HTTP ' + status + ').');
  }
  if (parsed.errors && parsed.errors.length) {
    throw new Error('Gazelle OAuth2 test failed: ' +
      parsed.errors.map(function (item) { return item.message; }).join('; '));
  }
  const connection = (parsed.data || parsed).allClients;
  if (!connection) throw new Error('Gazelle did not return the expected private API test result.');

  return {
    success: true,
    testedAt: new Date().toISOString(),
    clientCount: Number(connection.totalCount || 0),
    activeModeUnchanged: true,
  };
}

/** Only the service account can change the active authentication mode. */
function setGazelleAuthMode_(firebaseIdToken, requestedMode) {
  const appUser = requireAllowedUser_(firebaseIdToken);
  if (appUser.email !== 'service@msteinert.com') {
    throw new Error('Only service@msteinert.com can change Gazelle authentication.');
  }

  const mode = String(requestedMode || '').toLowerCase();
  const props = PropertiesService.getScriptProperties();
  if (mode === 'oauth') {
    if (props.getProperty('GAZELLE_OAUTH_INITIATED_BY') !== 'service@msteinert.com' ||
        !props.getProperty('GAZELLE_REFRESH_TOKEN')) {
      throw new Error('Complete OAuth2 authorization as service@msteinert.com before switching authentication.');
    }
    getGazelleOAuthAccessToken_(); // Validate/refresh the OAuth credential before switching.
  } else if (mode === 'api_key') {
    const key = props.getProperty('GAZELLE_API_KEY') ||
      props.getProperty('GAZELLE_API_TOKEN') ||
      props.getProperty('GAZELLE_API_SECRET');
    if (!key) throw new Error('No legacy Gazelle API key is configured.');
  } else {
    throw new Error('Choose either OAuth2 or API-key authentication.');
  }

  props.setProperty('GAZELLE_AUTH_MODE', mode);
  return getConnectionStatus(firebaseIdToken);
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
