import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import './styles.css';

function App() {
  const [status, setStatus] = useState('Testing Firestore...');

  useEffect(() => {
    async function testFirestore() {
      try {
        const testRef = doc(db, 'test', 'connection');

        await setDoc(testRef, {
          message: 'Firestore is connected',
          testedAt: new Date().toISOString(),
        });

        const snapshot = await getDoc(testRef);

        if (snapshot.exists()) {
          setStatus(snapshot.data().message);
        } else {
          setStatus('Firestore write succeeded, but read failed');
        }
      } catch (error) {
        console.error(error);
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