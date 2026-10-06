import { useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from './firebase';
import './styles.css';

function App() {
  const [pianos, setPianos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadPianos() {
      try {
        const snapshot = await getDocs(collection(db, 'pianos'));

        setPianos(
          snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })),
        );
      } catch (requestError) {
        setError(requestError.message || 'Unable to load piano records.');
      } finally {
        setLoading(false);
      }
    }

    loadPianos();
  }, []);

  return (
    <main className="app">
      <header className="page-header">
        <h1>Piano Records</h1>
        <p>{pianos.length} piano records</p>
      </header>

      {loading && <p>Loading piano records...</p>}

      {error && <p className="error">{error}</p>}

      {!loading && !error && pianos.length === 0 && (
        <p>No piano records found.</p>
      )}

      {!loading && !error && pianos.length > 0 && (
        <div className="table-container">
          <table className="piano-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Make</th>
                <th>Model</th>
                <th>Serial Number</th>
                <th>Type</th>
                <th>Year</th>
                <th>Location</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {pianos.map((piano) => (
                <tr key={piano.id}>
                  <td>{piano.referenceId || '—'}</td>
                  <td>{piano.make || '—'}</td>
                  <td>{piano.model || '—'}</td>
                  <td>{piano.serialNumber || '—'}</td>
                  <td>{piano.type || '—'}</td>
                  <td>{piano.year || '—'}</td>
                  <td>{piano.location || '—'}</td>
                  <td>{piano.status || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

export default App;
