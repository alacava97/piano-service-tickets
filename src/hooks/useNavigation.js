import { useEffect, useState } from 'react';

export default function useNavigation() {
  const [path, setPath] = useState(window.location.pathname);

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

  return { path, navigate };
}
