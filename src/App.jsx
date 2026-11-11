import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './firebase';
import LoginPage from './components/LoginPage';
import Navigation from './components/Navigation';
import AppRoutes from './components/AppRoutes';
import useLocations from './hooks/useLocations';
import useNavigation from './hooks/useNavigation';

function AuthenticatedApp() {
  const { path, navigate } = useNavigation();
  const { locations, setLocations, loading: locationsLoading } = useLocations();

  useEffect(() => {
    const closeMenusOnOutsidePointer = (event) => {
      document.querySelectorAll('.request-actions-menu[open]').forEach((menu) => {
        if (!menu.contains(event.target)) {
          menu.open = false;
        }
      });
    };

    document.addEventListener('pointerdown', closeMenusOnOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', closeMenusOnOutsidePointer);
    };
  }, []);

  return (
    <>
      <Navigation path={path} onNavigate={navigate} />
      <AppRoutes
        path={path}
        onNavigate={navigate}
        locations={locations}
        setLocations={setLocations}
        locationsLoading={locationsLoading}
      />
    </>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      const email = firebaseUser?.email?.trim().toLowerCase() ?? '';
      const allowed = Boolean(
        firebaseUser &&
        firebaseUser.emailVerified &&
        email.endsWith('@msteinert.com')
      );

      if (firebaseUser && !allowed) {
        await signOut(auth).catch(() => {});
      }

      setUser(allowed ? firebaseUser : null);
      setAuthLoading(false);
    });

    return unsubscribe;
  }, []);

  if (authLoading) {
    return (
      <main className="auth-loading" aria-live="polite">
        <div className="auth-loading-spinner" aria-hidden="true" />
        <p>Checking your sign-in…</p>
      </main>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return <AuthenticatedApp />;
}

export default App;
