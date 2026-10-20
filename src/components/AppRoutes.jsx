import PianoRecordsPage from '../pages/PianoRecordsPage';
import ServiceRequestPage from '../pages/ServiceRequestPage';
import ActiveRequestsPage from '../pages/ActiveRequestsPage';
import TechniciansPage from '../pages/TechniciansPage';
import SettingsPage from '../pages/SettingsPage';
import HelpPage from '../pages/HelpPage';
import GazelleTestPage from '../pages/GazelleTestPage';

export default function AppRoutes({ path, locations, setLocations, locationsLoading, onNavigate }) {
  const pianoMatch = path.match(/^\/pianos\/([^/]+)$/);
  if (pianoMatch) {
    return <ServiceRequestPage pianoId={decodeURIComponent(pianoMatch[1])} onNavigate={(destination) => onNavigate?.({ preventDefault() {} }, destination)} />;
  }

  switch (path) {
    case '/gazelle-test':
      return <GazelleTestPage />;
    case '/service-request':
      return <ServiceRequestPage onNavigate={(destination) => onNavigate?.({ preventDefault() {} }, destination)} />;
    case '/active-requests':
      return <ActiveRequestsPage />;
    case '/technicians':
      return <TechniciansPage />;
    case '/help':
      return <HelpPage />;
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
      return <PianoRecordsPage locations={locations} onNavigate={(destination) => onNavigate?.({ preventDefault() {} }, destination)} />;
  }
}
