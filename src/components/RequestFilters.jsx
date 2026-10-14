import { useEffect, useMemo, useState } from 'react';

export default function RequestFilters({ pianos, onChange, viewMode, onViewModeChange }) {
  const [location, setLocation] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [serviceCategory, setServiceCategory] = useState('');

  const locations = useMemo(
    () => [...new Set(pianos.map((piano) => piano.location).filter(Boolean))].sort((a, b) =>
      String(a).localeCompare(String(b))
    ),
    [pianos]
  );

  const makes = useMemo(
    () => [...new Set(pianos.map((piano) => piano.make).filter(Boolean))].sort((a, b) =>
      String(a).localeCompare(String(b))
    ),
    [pianos]
  );

  const models = useMemo(
    () => [...new Set(
      pianos
        .filter((piano) => !make || piano.make === make)
        .map((piano) => piano.model)
        .filter(Boolean)
    )].sort((a, b) => String(a).localeCompare(String(b))),
    [pianos, make]
  );

  useEffect(() => {
    if (model && !models.includes(model)) {
      setModel('');
    }
  }, [model, models]);

  useEffect(() => {
    onChange({ location, make, model, serviceCategory });
  }, [location, make, model, serviceCategory, onChange]);

  return (
    <div className="request-filters">
      <div className="request-filter-view-mode" role="group" aria-label="Service request view">
        <span className="request-filter-view-label">View</span>
        <button type="button" className={viewMode === 'dueDate' ? 'request-filter-view-button is-active' : 'request-filter-view-button'} aria-pressed={viewMode === 'dueDate'} onClick={() => onViewModeChange('dueDate')}>Sort by Due Date</button>
        <button type="button" className={viewMode === 'piano' ? 'request-filter-view-button is-active' : 'request-filter-view-button'} aria-pressed={viewMode === 'piano'} onClick={() => onViewModeChange('piano')}>Group by Piano</button>
      </div>
      <div className="form-field">
        <label htmlFor="request-filter-service-category">Service</label>
        <select
          id="request-filter-service-category"
          value={serviceCategory}
          onChange={(event) => setServiceCategory(event.target.value)}
        >
          <option value="">All service types</option>
          <option value="tech">Tech</option>
          <option value="case">Case</option>
          <option value="other">Other</option>
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="request-filter-location">Location</label>
        <select
          id="request-filter-location"
          value={location}
          onChange={(event) => setLocation(event.target.value)}
        >
          <option value="">All locations</option>
          {locations.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="request-filter-make">Make</label>
        <select
          id="request-filter-make"
          value={make}
          onChange={(event) => setMake(event.target.value)}
        >
          <option value="">All makes</option>
          {makes.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="request-filter-model">Model</label>
        <select
          id="request-filter-model"
          value={model}
          onChange={(event) => setModel(event.target.value)}
        >
          <option value="">All models</option>
          {models.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </div>
    </div>
  );
}
