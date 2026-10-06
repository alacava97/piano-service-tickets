import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import './styles.css';

function App() {
  const [status, setStatus] = useState('Starting Firestore test...');

  useEffect(() => {
    async function testFirestore() {
      try {
        setStatus('Firestore initialized...');

        const testRef = doc(db, 'test', 'connection');

        setStatus('Writing to Firestore...');

        await setDoc(testRef, {
          message: 'Firestore is connected',
          testedAt: new Date().toISOString(),
        });

        setStatus('Write succeeded. Reading from Firestore...');

        const snapshot = await getDoc(testRef);

        if (snapshot.exists()) {
          setStatus(snapshot.data().message);
        } else {
          setStatus('Read completed, but document does not exist');
        }
      } catch (error) {
        console.error('Firestore test failed:', error);
        setStatus(`Firestore error: ${error.message}`);
      }
    }

    testFirestore();
  }, []);

  return (
    <main className="app">
      <h1>Piano Service Tickets</h1>
      <p>Firebase proof of concept</p>
      <p>{status}</p>
    </main>
  );
}

export default App;