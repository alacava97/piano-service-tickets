import PianoRecordsPage from '../pages/PianoRecordsPage';
import ServiceRequestPage from '../pages/ServiceRequestPage';
import ActiveRequestsPage from '../pages/ActiveRequestsPage';
import TechniciansPage from '../pages/TechniciansPage';
import SettingsPage from '../pages/SettingsPage';
import DatabaseTestPage from '../pages/DatabaseTestPage';

export default function AppRoutes({ path, locations, setLocations, locationsLoading }) {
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
    case '/database-test':
      return <DatabaseTestPage />;
    case '/pianos':
    default:
      return <PianoRecordsPage locations={locations} />;
  }
}
