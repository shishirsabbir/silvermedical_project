import { useState } from 'react';
import { ActionButton, SearchBox, StatusBadge } from './components';
import './theme-guide.css';

const palette = [
  { name: 'Pine', hex: '#164B3B', color: 'var(--pine)', role: 'Primary actions' },
  { name: 'Pearl', hex: '#FFFEFB', color: 'var(--paper)', role: 'Reading surfaces' },
  { name: 'Mint', hex: '#D3EFDC', color: 'var(--mint)', role: 'Selected navigation' },
  { name: 'Ink', hex: '#17392E', color: 'var(--ink)', role: 'Primary text' },
  { name: 'Peach', hex: '#F9E3D5', color: 'var(--peach)', role: 'Workspace accent' },
  { name: 'Lilac', hex: '#EBE1F3', color: 'var(--lilac)', role: 'Workspace accent' },
];

type SampleStatus = 'Ready' | 'In review' | 'On hold';

export function ThemeGuide() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SampleStatus>('In review');
  const search = query.trim().toLowerCase();
  const colors = palette.filter(({ name, hex, role }) =>
    [name, hex, role].some((value) => value.toLowerCase().includes(search)),
  );

  return (
    <div className="staff-guide">
      <section aria-labelledby="guide-palette" className="staff-guide-card">
        <div className="staff-guide-card-heading">
          <h2 id="guide-palette">Colour palette</h2>
          <div className="staff-guide-search">
            <SearchBox label="Find a colour" placeholder="Find a colour" value={query} onChange={setQuery} />
          </div>
        </div>
        {colors.length > 0 ? (
          <ul className="staff-guide-colours">
            {colors.map(({ name, hex, color, role }) => (
              <li key={name}>
                <span className="staff-guide-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
                <strong>{name}</strong>
                <code>{hex}</code>
                <small>{role}</small>
              </li>
            ))}
          </ul>
        ) : (
          <div className="staff-guide-empty">
            <p role="status">No matching colours.</p>
            <ActionButton variant="secondary" onClick={() => setQuery('')}>Clear search</ActionButton>
          </div>
        )}
      </section>

      <div className="staff-guide-pair">
        <section aria-labelledby="guide-type" className="staff-guide-card">
          <h2 id="guide-type">Typography</h2>
          <dl className="staff-guide-type">
            <div>
              <dt>Interface · Manrope</dt>
              <dd className="staff-guide-sans">Catalogue review</dd>
            </div>
            <div>
              <dt>Editorial · Cormorant Garamond</dt>
              <dd className="staff-guide-serif">The Silver Edit</dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="guide-controls" className="staff-guide-card">
          <h2 id="guide-controls">Review controls</h2>
          <div className="staff-guide-review">
            <span>Sample product status</span>
            <span role="status" aria-live="polite"><StatusBadge status={status} /></span>
          </div>
          <div className="staff-guide-actions">
            <ActionButton disabled={status === 'Ready'} onClick={() => setStatus('Ready')}>Mark ready</ActionButton>
            <ActionButton variant="secondary" onClick={() => setStatus(status === 'On hold' ? 'In review' : 'On hold')}>
              {status === 'On hold' ? 'Return to review' : 'Place on hold'}
            </ActionButton>
          </div>
          <p className="staff-guide-keyboard"><kbd>Tab</kbd> moves focus. <kbd>Enter</kbd> activates the focused button.</p>
        </section>
      </div>
    </div>
  );
}
