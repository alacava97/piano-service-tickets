import './styles.css';
import Navigation from './components/Navigation';
import AppRoutes from './components/AppRoutes';
import useLocations from './hooks/useLocations';
import useNavigation from './hooks/useNavigation';

function App() {
  const { path, navigate } = useNavigation();
  const { locations, setLocations, loading: locationsLoading } = useLocations();

  return (
    <>
      <Navigation path={path} onNavigate={navigate} />
      <AppRoutes
        path={path}
        locations={locations}
        setLocations={setLocations}
        locationsLoading={locationsLoading}
      />
    </>
  );
}

export default App;
