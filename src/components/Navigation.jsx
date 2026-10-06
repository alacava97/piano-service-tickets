import { useState } from 'react';

export default function Navigation({ path, onNavigate }) {
  const [menuOpen, setMenuOpen] = useState(false);

  const links = [
    ['/active-requests', 'Service Requests'],
    ['/service-request', 'Submit a Request'],
    ['/pianos', 'Pianos'],
    ['/technicians', 'Technicians'],
    ['/settings', 'Settings'],
  ];

  function handleNavigate(event, href) {
    onNavigate(event, href);
    setMenuOpen(false);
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
        </div>
      </div>
    </nav>
  );
}
