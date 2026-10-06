import { getApp } from 'firebase/app';
import './styles.css';

function App() {
  let firebaseStatus = 'Firebase connected';

  try {
    getApp();
  } catch {
    firebaseStatus = 'Firebase connection failed';
  }

  return (
    <main className="app">
      <h1>Piano Service Tickets</h1>
      <p>Firebase proof of concept</p>
      <p>{firebaseStatus}</p>
    </main>
  );
}

export default App;