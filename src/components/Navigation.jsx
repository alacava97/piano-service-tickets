export default function Navigation({ path, onNavigate }) {
  const links = [
    ['/active-requests', 'Service Requests'],
    ['/service-request', 'Submit a Request'],
    ['/pianos', 'Pianos'],
    ['/technicians', 'Technicians'],
    ['/settings', 'Settings'],
  ];

  return (
    <nav className="navigation">
      <div className="navigation-inner">
        {links.map(([href, label]) => (
          <a
            key={href}
            href={href}
            className={path === href ? 'active' : ''}
            onClick={(event) => onNavigate(event, href)}
          >
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}
