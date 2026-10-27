import GazellePianosPage from '../pages/GazellePianosPage';
import ServiceRequestPage from '../pages/ServiceRequestPage';
import ActiveRequestsPage from '../pages/ActiveRequestsPage';
import TechniciansPage from '../pages/TechniciansPage';
import SettingsPage from '../pages/SettingsPage';
import HelpPage from '../pages/HelpPage';
import SecretGazelleRefreshPage from '../pages/SecretGazelleRefreshPage';

export default function AppRoutes({ path, locations, setLocations, locationsLoading, onNavigate }) {
  const gazelleMatch = path.match(/^\/gazelle-pianos\/([^/?]+)/);
  if (gazelleMatch) {
    const params = new URLSearchParams(window.location.search);
    const gazelleId = decodeURIComponent(gazelleMatch[1]);
    const externalPiano = {
      id: `gazelle__${gazelleId}`,
      make: params.get('make') || '',
      model: params.get('model') || '',
      serialNumber: params.get('serialNumber') || '',
      location: params.get('location') || '',
      gazelleId,
      gazelleClientId: params.get('clientId') || '',
      source: 'gazelle',
    };
    return <ServiceRequestPage pianoId={externalPiano.id} externalPiano={externalPiano} onNavigate={(destination) => onNavigate?.({ preventDefault() {} }, destination)} />;
  }

  const pianoMatch = path.match(/^\/pianos\/([^/]+)$/);
  if (pianoMatch) {
    return <ServiceRequestPage pianoId={decodeURIComponent(pianoMatch[1])} onNavigate={(destination) => onNavigate?.({ preventDefault() {} }, destination)} />;
  }

  switch (path) {
    case '/service-request':
      return <ServiceRequestPage onNavigate={(destination) => onNavigate?.({ preventDefault() {} }, destination)} />;
    case '/active-requests':
      return <ActiveRequestsPage />;
    case '/technicians':
      return <TechniciansPage />;
    case '/help':
      return <HelpPage />;
    case '/secret-gazelle-refresh':
      return <SecretGazelleRefreshPage />;
    case '/settings':
      return (
        <SettingsPage
          locations={locations}
          setLocations={setLocations}
          loading={locationsLoading}
        />
      );
    case '/pianos':
    case '/gazelle-pianos':
    default:
      return <GazellePianosPage locations={locations} locationsLoading={locationsLoading} onNavigate={(destination) => onNavigate?.({ preventDefault() {} }, destination)} />;
  }
}
