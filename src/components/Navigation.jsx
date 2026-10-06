export default function Navigation({ path, onNavigate }) {
  const links = [
    ['/pianos', 'Piano Records'],
    ['/service-request', 'Service Request'],
    ['/active-requests', 'Active Requests'],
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
