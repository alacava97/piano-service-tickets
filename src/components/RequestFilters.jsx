import { useEffect, useMemo, useState } from 'react';

export default function RequestFilters({ pianos, onChange }) {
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
