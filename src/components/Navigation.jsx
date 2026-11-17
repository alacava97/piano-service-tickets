import { useState } from 'react';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';

export default function Navigation({ path, onNavigate }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  const email = auth.currentUser?.email?.trim().toLowerCase() || '';
  const canRefreshGazelle = auth.currentUser?.emailVerified &&
    ['service@msteinert.com', 'alexl@msteinert.com'].includes(email);

  const links = [
    ['/active-requests', 'Service Requests'],
    ['/gazelle-pianos', 'Gazelle Pianos'],
    ['/technicians', 'Technicians'],
    ['/settings', 'Settings'],
    ['/help', 'Help'],
    ...(canRefreshGazelle ? [['/secret-gazelle-refresh', 'Kayla’s super secret page']] : []),
  ];

  function handleNavigate(event, href) {
    onNavigate(event, href);
    setMenuOpen(false);
  }

  async function handleLogout() {
    setLogoutError('');
    try {
      await signOut(auth);
      setMenuOpen(false);
    } catch {
      setLogoutError('Unable to sign out. Please try again.');
    }
  }

  return (
    <nav className="navigation">
      <div className="navigation-inner">
        <button
          type="button"
          className={`navigation-menu-button${menuOpen ? ' open' : ''}`}
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>

        <div className={`navigation-links${menuOpen ? ' open' : ''}`}>
          {links.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className={path === href ? 'active' : ''}
              onClick={(event) => handleNavigate(event, href)}
            >
              {label}
            </a>
          ))}
          <button
            type="button"
            className="navigation-logout-button"
            onClick={handleLogout}
          >
            Sign out
          </button>
          {logoutError && <p className="navigation-logout-error" role="alert">{logoutError}</p>}
        </div>
      </div>
    </nav>
  );
}
