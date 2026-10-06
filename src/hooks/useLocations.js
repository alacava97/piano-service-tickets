import { useEffect, useState } from 'react';
import { addDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

const DEFAULT_LOCATIONS = ['Waltham', 'Newton'];

export default function useLocations() {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadLocations() {
      try {
        const snapshot = await getDocs(collection(db, 'locations'));
        let loaded = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .filter((location) => location.name);

        if (!loaded.length) {
          const documents = await Promise.all(
            DEFAULT_LOCATIONS.map((name) =>
              addDoc(collection(db, 'locations'), {
                name,
                createdAt: serverTimestamp(),
              })
            )
          );

          loaded = documents.map((document, index) => ({
            id: document.id,
            name: DEFAULT_LOCATIONS[index],
          }));
        }

        setLocations(
          loaded.sort((a, b) => a.name.localeCompare(b.name))
        );
      } catch {
        setLocations([]);
      } finally {
        setLoading(false);
      }
    }

    loadLocations();
  }, []);

  return { locations, setLocations, loading };
}
