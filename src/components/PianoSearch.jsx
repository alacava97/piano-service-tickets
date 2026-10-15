import { useEffect, useMemo, useState } from 'react';

export default function PianoSearch({ pianos, value, onChange, showRemove = true }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = pianos.find((piano) => piano.id === value);

  useEffect(() => {
    if (!open) return;

    function handleDocumentMouseDown(event) {
      if (!event.target.closest('.piano-search')) setOpen(false);
    }

    document.addEventListener('mousedown', handleDocumentMouseDown);
    return () => document.removeEventListener('mousedown', handleDocumentMouseDown);
  }, [open]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return pianos;

    return pianos.filter((piano) =>
      [piano.make, piano.model, piano.serialNumber, piano.location]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(search))
    );
  }, [pianos, query]);

  if (selected) {
    return (
      <div className="selected-piano">
        <span>
          <strong>
            {[selected.make, selected.model].filter(Boolean).join(' ') || 'Piano record not found'}
            {selected.serialNumber ? ` - ${selected.serialNumber}` : ''}
          </strong>
        </span>
        {showRemove && (
          <button type="button" className="clear-button" onClick={() => onChange('')}>
            Remove
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="piano-search">
      <input
        type="text"
        value={query}
        placeholder="Search by make, model, serial number, or location"
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        autoComplete="off"
      />
      {open && (
        <div className="piano-search-results">
          {filtered.length ? (
            filtered.map((piano) => (
              <button
                type="button"
                className="piano-search-option"
                key={piano.id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(piano.id);
                  setQuery('');
                  setOpen(false);
                }}
              >
                <strong>
                  {[piano.make, piano.model].filter(Boolean).join(' ') || 'Piano record not found'}
                  {piano.serialNumber ? ` - ${piano.serialNumber}` : ''}
                </strong>
                {piano.location && <span>{piano.location}</span>}
              </button>
            ))
          ) : (
            <div className="piano-search-empty">No pianos found.</div>
          )}
        </div>
      )}
    </div>
  );
}
