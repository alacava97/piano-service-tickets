import { useEffect, useState } from 'react';
import './styles.css';

function App() {
  const [connected, setConnected] = useState(false);
  const [pianos, setPianos] = useState([]);
  const [totalCount, setTotalCount] = useState(null);
  const [error, setError] = useState('');

  async function checkStatus() {
    const response = await fetch('/api/gazelle/status');
    const data = await response.json();
    setConnected(data.connected);
  }

  async function connectGazelle() {
    window.open('/api/gazelle/authorize', 'gazelle-auth', 'width=600,height=700');
  }

  async function loadPianos() {
    setError('');

    try {
      const response = await fetch('/api/gazelle/pianos');
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Unable to retrieve pianos from Gazelle.');
      }

      if (data.errors?.length) {
        throw new Error(data.errors.map((item) => item.message).join(', '));
      }

      setPianos(data.data?.allPianos?.nodes || []);
      setTotalCount(data.data?.allPianos?.totalCount ?? null);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  useEffect(() => {
    checkStatus();

    function handleMessage(event) {
      if (event.origin !== window.location.origin) {
        return;
      }

      if (event.data?.type === 'gazelle-connected') {
        setConnected(true);
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  return (
    <main className="app">
      <h1>Piano Service Tickets</h1>
      <p>Gazelle integration proof of concept</p>

      {!connected ? (
        <button type="button" onClick={connectGazelle}>
          Connect Gazelle
        </button>
      ) : (
        <>
          <p>Gazelle connected.</p>
          <button type="button" onClick={loadPianos}>
            Retrieve Pianos
          </button>
        </>
      )}

      {error && <p>{error}</p>}

      {totalCount !== null && <p>Gazelle reports {totalCount} pianos.</p>}

      {pianos.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Reference</th>
              <th>Make</th>
              <th>Model</th>
              <th>Serial Number</th>
              <th>Location</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {pianos.map((piano) => (
              <tr key={piano.id}>
                <td>{piano.referenceId}</td>
                <td>{piano.make}</td>
                <td>{piano.model}</td>
                <td>{piano.serialNumber}</td>
                <td>{piano.location}</td>
                <td>{piano.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

export default App;
