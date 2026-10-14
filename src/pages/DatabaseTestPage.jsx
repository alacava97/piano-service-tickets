import { useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore';
import { auth, db } from '../firebase';

const COLLECTIONS = [
  { name: 'pianos', label: 'Pianos' },
  { name: 'locations', label: 'Locations' },
  { name: 'technicians', label: 'Technicians' },
  { name: 'serviceRequests', label: 'Service requests' },
  { name: 'activeServiceRequests', label: 'Active service requests' },
];

const TIMEOUT_MS = 15000;

function withTimeout(promise, timeoutMs = TIMEOUT_MS) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const error = new Error(`Request timed out after ${timeoutMs / 1000} seconds.`);
      error.code = 'timeout';
      reject(error);
    }, timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}

function errorMessage(error) {
  const code = error?.code || 'unknown';
  const messages = {
    'permission-denied': 'Firestore security rules denied this request. Confirm the user is signed in, email-verified, and has an @msteinert.com email address.',
    unauthenticated: 'The request was unauthenticated. Sign in again and retry.',
    timeout: 'No response was received before the timeout. Check network connectivity and Firebase configuration.',
    'unavailable': 'Firestore is temporarily unavailable or the network request failed.',
    'failed-precondition': 'The request failed a Firestore precondition. Check the database and query configuration.',
  };
  return { code, message: messages[code] || error?.message || 'An unexpected error occurred.' };
}

export default function DatabaseTestPage() {
  const [results, setResults] = useState([]);
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState(null);
  const [finishedAt, setFinishedAt] = useState(null);

  async function runTest(label, operation) {
    const started = performance.now();
    try {
      const details = await withTimeout(operation());
      return {
        label,
        status: 'success',
        durationMs: Math.round(performance.now() - started),
        details,
      };
    } catch (error) {
      const info = errorMessage(error);
      return {
        label,
        status: 'error',
        durationMs: Math.round(performance.now() - started),
        code: info.code,
        details: info.message,
      };
    }
  }

  async function runAllTests() {
    if (running) return;
    setRunning(true);
    setResults([]);
    setFinishedAt(null);
    setStartedAt(new Date().toISOString());

    try {
      const user = auth.currentUser;
      const authResult = {
        label: 'Authentication',
        status: user && user.emailVerified && user.email?.toLowerCase().endsWith('@msteinert.com') ? 'success' : 'error',
        durationMs: 0,
        details: user
          ? `Signed in as ${user.email || '(no email)'}. Email verified: ${user.emailVerified ? 'yes' : 'no'}.`
          : 'No Firebase user is currently signed in.',
      };
      setResults([authResult]);

      const collectionResults = [];
      for (const item of COLLECTIONS) {
        const result = await runTest(item.label, async () => {
          const snapshot = await getDocs(query(collection(db, item.name), limit(1)));
          return snapshot.empty
            ? 'Read succeeded; no documents were returned. This does not prove the collection exists, because Firestore does not expose empty collections.'
            : `Read succeeded; found at least one document (sample ID: ${snapshot.docs[0].id}).`;
        });
        collectionResults.push({ ...result, collection: item.name });
        setResults([authResult, ...collectionResults]);
      }

      const settingsResult = await runTest('Settings document', async () => {
        const snapshot = await getDoc(doc(db, 'settings', 'serviceRequests'));
        return snapshot.exists()
          ? 'Document settings/serviceRequests exists and is readable.'
          : 'Read succeeded, but settings/serviceRequests does not exist.';
      });
      setResults([authResult, ...collectionResults, settingsResult]);
      setFinishedAt(new Date().toISOString());
    } finally {
      setRunning(false);
      setFinishedAt((value) => value || new Date().toISOString());
    }
  }

  const passed = results.filter((result) => result.status === 'success').length;
  const failed = results.filter((result) => result.status === 'error').length;

  return (
    <main className="app database-test-page">
      <header className="page-header">
        <h1>Database diagnostics</h1>
        <p>Run read-only checks against the Firestore database used by this app.</p>
      </header>

      <section className="database-test-panel" aria-labelledby="database-test-project">
        <h2 id="database-test-project">Connection details</h2>
        <dl className="database-test-meta">
          <div><dt>Firebase project</dt><dd>{import.meta.env.VITE_FIREBASE_PROJECT_ID || 'Not configured'}</dd></div>
          <div><dt>Signed-in user</dt><dd>{auth.currentUser?.email || 'Not signed in'}</dd></div>
          <div><dt>Checks</dt><dd>Authentication, 5 collections, 1 settings document</dd></div>
          <div><dt>Timeout per read</dt><dd>15 seconds</dd></div>
        </dl>
        <p className="database-test-note">
          These checks only read data; they do not create, change, or delete documents.
          Empty collection reads are reported as readable, not as proof that a collection exists.
        </p>
        <button className="submit-button" type="button" onClick={runAllTests} disabled={running}>
          {running ? 'Testing database…' : 'Run database tests'}
        </button>
      </section>

      {(startedAt || results.length > 0) && (
        <section className="database-test-results" aria-live="polite">
          <div className="database-test-results-heading">
            <h2>Test results</h2>
            <p>{passed} passed · {failed} failed · {results.length} completed</p>
          </div>
          {results.map((result) => (
            <article className="database-test-result" key={result.label}>
              <div className="database-test-result-heading">
                <strong>{result.label}</strong>
                <span className={`database-test-status database-test-status--${result.status}`}>
                  {result.status === 'success' ? 'Passed' : 'Failed'}
                </span>
              </div>
              <p>{result.details}</p>
              {result.code && <code>Error code: {result.code}</code>}
              <small>{result.durationMs} ms</small>
            </article>
          ))}
          {running && <p className="database-test-note">Tests are running. Slow requests will be marked as timed out after 15 seconds.</p>}
          {finishedAt && !running && <p className="database-test-note">Finished: {new Date(finishedAt).toLocaleString()}</p>}
        </section>
      )}
    </main>
  );
}
