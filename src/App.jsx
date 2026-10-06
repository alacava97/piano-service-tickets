import { useEffect, useState } from 'react';
import { addDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import './styles.css';
import Navigation from './components/Navigation';
import PianoRecordsPage from './pages/PianoRecordsPage';
import ServiceRequestPage from './pages/ServiceRequestPage';
import ActiveRequestsPage from './pages/ActiveRequestsPage';
import TechniciansPage from './pages/TechniciansPage';
import SettingsPage from './pages/SettingsPage';

function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [locations, setLocations] = useState([]);
  const [locationsLoading, setLocationsLoading] = useState(true);

  useEffect(() => {
    getDocs(collection(db, 'locations'))
      .then((snapshot) => {
        let loaded = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .filter((location) => location.name);

        if (!loaded.length) {
          return Promise.all(
            ['Waltham', 'Newton'].map((name) =>
              addDoc(collection(db, 'locations'), {
                name,
                createdAt: serverTimestamp(),
              })
            )
          ).then((documents) => {
            loaded = documents.map((document, index) => ({
              id: document.id,
              name: ['Waltham', 'Newton'][index],
            }));
            setLocations(loaded.sort((a, b) => a.name.localeCompare(b.name)));
          });
        }

        setLocations(loaded.sort((a, b) => a.name.localeCompare(b.name)));
        return null;
      })
      .catch(() => setLocations([]))
      .finally(() => setLocationsLoading(false));
  }, []);

  useEffect(() => {
    const handlePopState = () => setPath(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigate(event, destination) {
    event.preventDefault();
    window.history.pushState({}, '', destination);
    setPath(destination);
  }

  function renderPage() {
    switch (path) {
      case '/service-request':
        return <ServiceRequestPage />;
      case '/active-requests':
        return <ActiveRequestsPage />;
      case '/technicians':
        return <TechniciansPage />;
      case '/settings':
        return (
          <SettingsPage
            locations={locations}
            setLocations={setLocations}
            loading={locationsLoading}
          />
        );
      case '/pianos':
      default:
        return <PianoRecordsPage locations={locations} />;
    }
  }

  return (
    <>
      <Navigation path={path} onNavigate={navigate} />
      {renderPage()}
    </>
  );
}

export default App;
