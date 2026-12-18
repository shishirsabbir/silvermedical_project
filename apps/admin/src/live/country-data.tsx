import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Flag, ImagePlus, Images, Plus, RotateCcw } from 'lucide-react';
import { Badge, Button, Textarea } from 'tilework-ui';
import { formText, save, useResource } from './api';
import { readBase64 } from './editor-images';
import { Editor, Field, GridTable, LoadState, Panel, SearchBox, SelectField, TaskForm } from './kit';
import './country-data.css';

const path = '/admin/countries';
const pageSize = 25;
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
type Currency = { code: string; name: string; symbol: string; decimal_digits: number };
type Country = {
  code: string; name: string; alpha3: string; numericCode: string; slug: string; region: string | null; subregion: string | null;
  timezones: string[]; currencies: Currency[]; tlds: string[]; flagUrl: string | null; flagSource: 'bundled' | 'upload' | 'library' | null;
  hasBundledFlag: boolean; referenceVersion: string | null; revision: number; updatedAt: string;
};
type Countries = { items: Country[]; total: number; limit: number; offset: number; regions: string[]; reference: { version: string; date: string } | null };
type CountryEvent = { id: string; actor: string; action: string; reason: string; previous: Country | null; current: Country; createdAt: string };
type FlagImage = { id: string; name: string; sku: string; filename: string; thumbnail: string };
type FlagMode = 'upload' | 'library' | 'restore';

const countryHref = (code?: string, filter = '') => '#countries' + (code ? '/' + encodeURIComponent(code) : '') + (filter ? '?' + filter : '');
const flagNames = { bundled: 'Bundled flag', upload: 'Uploaded flag', library: 'Media Library flag' };

function FlagPicture({ country, large = false }: { country: Country; large?: boolean }) {
  const [failed, setFailed] = useState<string>();
  return <span className={'country-flag' + (large ? ' country-flag--large' : '')}>
    {country.flagUrl && country.flagUrl !== failed ? <img src={country.flagUrl} alt={large ? country.name + ' flag' : ''} loading="lazy" decoding="async"
      onError={() => setFailed(country.flagUrl ?? undefined)} /> : <Flag size={large ? 24 : 16} aria-label={large ? 'No flag available' : undefined} aria-hidden={!large} />}
  </span>;
}

export function CountryData({ route, role }: { route: string; role: string }) {
  const [hash, search = ''] = route.split('?');
  const selected = /^#countries\/([a-z]{2})$/i.exec(hash)?.[1]?.toUpperCase();
  const canEdit = ['admin', 'catalogue'].includes(role);
  return selected ? <CountryDetail key={selected} code={selected} search={search} canEdit={canEdit} /> : <CountryDirectory search={search} canEdit={canEdit} />;
}

function CountryDirectory({ search, canEdit }: { search: string; canEdit: boolean }) {
  const [creating, setCreating] = useState(false);
  const filter = new URLSearchParams(search);
  const query = filter.get('q') ?? '';
  const region = filter.get('region') ?? '';
  const offset = Math.max(0, Math.min(100000, Math.floor(Number(filter.get('offset')) || 0)));
  const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) });
  if (query) params.set('q', query);
  if (region) params.set('region', region);
  const source = useResource<Countries>(path + '?' + params);
  const data = source.data;
  function changeFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    if (formText(form, 'q')) next.set('q', formText(form, 'q'));
    if (formText(form, 'region')) next.set('region', formText(form, 'region'));
    location.hash = countryHref(undefined, next.toString());
  }
  function move(value: number) {
    if (value > 0) filter.set('offset', String(value));
    else filter.delete('offset');
    location.hash = countryHref(undefined, filter.toString());
  }
  return <div className="live-stack country-data">
    <Panel title="Countries and territories" tools={canEdit && <Button variant="primary" type="button" onClick={() => setCreating(true)}>
      <Plus size={17} aria-hidden="true" /> Add country
    </Button>}>
      <form className="country-filters" key={`${query}:${region}`} onSubmit={changeFilters}>
        <Field label="Search countries" name="q" type="search" defaultValue={query} maxLength={120} placeholder="Country name or ISO code" />
        <SelectField label="Region" name="region" required={false} defaultValue={region}>
          <option value="">All regions</option>
          {[...new Set([region, ...data?.regions ?? []].filter(Boolean))].map((area) => <option key={area} value={area}>{area}</option>)}
        </SelectField>
        <Button variant="default" type="submit">Apply filters</Button>
        {(query || region) && <a href={countryHref()} className="text-link">Clear filters</a>}
      </form>
      {!data || source.error ? <LoadState error={source.error} retry={source.reload} /> : <>
        <div className="country-results" aria-live="polite">
          <span>{data.total} {data.total === 1 ? 'country or territory' : 'countries and territories'}</span>
          {data.reference && <small>Reference snapshot <time dateTime={data.reference.date}>{data.reference.date}</time></small>}
        </div>
        <GridTable headings={['Country', 'ISO codes', 'Region', 'Currencies', 'Action']} empty={data.items.length ? undefined : 'No matching countries.'}>
          {data.items.map(record => <tr key={record.code}>
            <td><a href={countryHref(record.code, search)} className="country-main-link">
              <FlagPicture country={record} /> <strong>{record.name}</strong>
            </a></td>
            <td><code>{[record.code, record.alpha3, record.numericCode].filter(Boolean).join(' / ')}</code></td>
            <td>{record.region || '—'}{record.subregion && <small>{record.subregion}</small>}</td>
            <td>{record.currencies.map(currency => currency.code).join(', ') || '—'}</td>
            <td><a href={countryHref(record.code, search)} className="text-link" aria-label={`View ${record.name}`}>View</a></td>
          </tr>)}
        </GridTable>
        {(offset > 0 || data.total > pageSize) && <div className="country-pager">
          <span>Page {Math.floor(offset / pageSize) + 1} of {Math.max(1, Math.ceil(data.total / pageSize))}</span>
          <Button variant="default" disabled={offset === 0} onClick={() => move(Math.max(0, offset - pageSize))}>Previous</Button>
          <Button variant="default" disabled={offset + pageSize >= data.total} onClick={() => move(offset + pageSize)}>Next</Button>
        </div>}
      </>}
    </Panel>
    {creating && <MetadataEditor close={() => setCreating(false)} saved={(record) => { setCreating(false); location.hash = countryHref(record.code, search); }} />}
  </div>;
}

function CountryDetail({ code, search, canEdit }: { code: string; search: string; canEdit: boolean }) {
  const source = useResource<Country>(`${path}/${encodeURIComponent(code)}`, true);
  const [editing, setEditing] = useState<'metadata' | FlagMode | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const country = source.data;
  const done = () => { setEditing(null); source.reload(); setHistoryVersion(value => value + 1); };
  return <div className="live-stack country-data">
    <a href={countryHref(undefined, search)} className="text-link country-back"><ArrowLeft size={16} aria-hidden="true" /> Back to countries</a>
    {(!country || source.error) && <LoadState error={source.error} retry={source.reload} stale={Boolean(country)} />}
    {country && <>
      <div className="country-overview">
        <Panel title={country.name} tools={<div className="country-code-tools"><Badge accent="blue">{country.code}</Badge>
          {canEdit && <Button variant="primary" disabled={Boolean(source.error)} onClick={() => setEditing('metadata')}>Edit country</Button>}</div>}>
          <dl className="country-facts">
            <div><dt>ISO alpha-3</dt><dd>{country.alpha3 || '—'}</dd></div>
            <div><dt>ISO numeric</dt><dd>{country.numericCode || '—'}</dd></div>
            <div><dt>Region</dt><dd>{country.region || '—'}</dd></div>
            <div><dt>Subregion</dt><dd>{country.subregion || '—'}</dd></div>
            <div><dt>Slug</dt><dd><code>{country.slug}</code></dd></div>
            <div><dt>Country-code domains</dt><dd>{country.tlds.join(', ') || '—'}</dd></div>
            <div className="country-fact-wide"><dt>Timezones</dt><dd>{country.timezones.length ? <ul>{country.timezones.map(zone => <li key={zone}>{zone}</li>)}</ul> : '—'}</dd></div>
          </dl>
        </Panel>
        <Panel title="Country flag">
          <div className="country-flag-section">
            <FlagPicture country={country} large />
            <span>{country.flagSource ? flagNames[country.flagSource] : 'No flag installed'}</span>
            {canEdit && <div className="country-flag-actions">
              <Button variant="default" disabled={Boolean(source.error)} onClick={() => setEditing('upload')}><ImagePlus size={16} aria-hidden="true" /> Upload flag</Button>
              <Button variant="default" disabled={Boolean(source.error)} onClick={() => setEditing('library')}><Images size={16} aria-hidden="true" /> Choose from Media Library</Button>
              {country.hasBundledFlag && country.flagSource !== 'bundled' && <Button variant="subtle" disabled={Boolean(source.error)} onClick={() => setEditing('restore')}>
                <RotateCcw size={16} aria-hidden="true" /> Restore bundled flag
              </Button>}
            </div>}
          </div>
        </Panel>
      </div>
      <Panel title="Currencies">
        <GridTable headings={['Code', 'Name', 'Symbol', 'Decimal digits']} empty={country.currencies.length ? undefined : 'No currencies recorded.'}>
          {country.currencies.map(currency => <tr key={currency.code}><td><code>{currency.code}</code></td><td>{currency.name}</td><td>{currency.symbol || '—'}</td><td>{currency.decimal_digits}</td></tr>)}
        </GridTable>
      </Panel>
      <CountryHistory key={historyVersion} code={country.code} />
      {editing === 'metadata' && <MetadataEditor existing={country} close={() => setEditing(null)} saved={done} />}
      {editing && editing !== 'metadata' && <FlagEditor country={country} mode={editing} close={() => setEditing(null)} saved={done} />}
    </>}
  </div>;
}

function valuesOfList(data: FormData, field: string) {
  return formText(data, field).split(/[\n,]/).map(value => value.trim()).filter(Boolean);
}

function MetadataEditor({ existing, close, saved }: { existing?: Country; close: () => void; saved: (record: Country) => void }) {
  const [currencies, setCurrencies] = useState(() => (existing?.currencies ?? []).map((currency, key) => ({ ...currency, key: String(key) })));
  return <Editor title={existing ? 'Edit country' : 'Add country'} description={existing?.name} close={close}>
    <TaskForm submit={existing ? 'Save country' : 'Add country'} action={async (form) => {
      const codes = form.getAll('currencyCode'), names = form.getAll('currencyName');
      const symbols = form.getAll('currencySymbol'), decimals = form.getAll('currencyDigits');
      const body = {
        code: existing?.code ?? formText(form, 'code'), name: formText(form, 'name'), slug: formText(form, 'slug'),
        alpha3: formText(form, 'alpha3'), numericCode: formText(form, 'numericCode'), region: formText(form, 'region'),
        subregion: formText(form, 'subregion'), timezones: valuesOfList(form, 'timezones'), tlds: valuesOfList(form, 'tlds'),
        currencies: codes.map((code, index) => ({ code, name: names[index], symbol: symbols[index], decimal_digits: Number(decimals[index]) })),
        reason: formText(form, 'reason'), ...(existing ? { revision: existing.revision } : {}),
      };
      saved(await save<Country>(existing ? `${path}/${existing.code}` : path, body, existing ? 'PATCH' : 'POST'));
    }}>
      <div className="country-edit-grid">
        <Field label="Country or territory name" name="name" defaultValue={existing?.name} maxLength={120} required />
        <Field label="ISO alpha-2" name="code" defaultValue={existing?.code} disabled={Boolean(existing)} maxLength={2} pattern="[A-Za-z]{2}" required />
        <Field label="ISO alpha-3" name="alpha3" defaultValue={existing?.alpha3} pattern="[A-Za-z]{3}" maxLength={3} />
        <Field label="ISO numeric" name="numericCode" defaultValue={existing?.numericCode} pattern="[0-9]{3}" inputMode="numeric" maxLength={3} />
        <Field label="Region" name="region" defaultValue={existing?.region ?? ''} maxLength={100} />
        <Field label="Subregion" name="subregion" defaultValue={existing?.subregion ?? ''} maxLength={100} />
        <Field label="Slug" name="slug" defaultValue={existing?.slug} maxLength={120} placeholder="Generated from name when blank" />
        <Field label="Country-code domains" name="tlds" defaultValue={existing?.tlds.join(', ')} placeholder="e.g. .gb, .uk" />
      </div>
      <Textarea name="timezones" label="Timezones" rows={3} defaultValue={existing?.timezones.join('\n')} placeholder="One identifier per line, e.g. Europe/London" />
      <section className="country-currency-editor" aria-label="Currencies">
        <h3>Currencies</h3>
        {currencies.map((currency, index) => <fieldset key={currency.key} className="country-currency-fields">
          <legend>Currency {index + 1}</legend>
          <Field label="Code" name="currencyCode" defaultValue={currency.code} maxLength={3} pattern="[A-Za-z]{3}" required />
          <Field label="Name" name="currencyName" defaultValue={currency.name} maxLength={100} required />
          <Field label="Symbol" name="currencySymbol" defaultValue={currency.symbol} maxLength={20} />
          <Field label="Decimal digits" name="currencyDigits" type="number" defaultValue={currency.decimal_digits} min={0} max={6} required />
          <Button variant="subtle" type="button" aria-label={`Remove currency ${index + 1}`} onClick={() => setCurrencies(list => list.filter(item => item.key !== currency.key))}>Remove</Button>
        </fieldset>)}
        <Button variant="default" type="button" disabled={currencies.length >= 20} onClick={() => setCurrencies(list => [...list,
          { key: crypto.randomUUID(), code: '', name: '', symbol: '', decimal_digits: 2 }])}><Plus size={15} aria-hidden="true" /> Add currency</Button>
      </section>
      <Field label="Change reason (optional)" name="reason" maxLength={400} />
    </TaskForm>
  </Editor>;
}

function FlagEditor({ country, mode, close, saved }: { country: Country; mode: FlagMode; close: () => void; saved: () => void }) {
  const title = { upload: 'Upload flag', library: 'Choose from Media Library', restore: 'Restore bundled flag' }[mode];
  const [selected, setSelected] = useState<FlagImage | null>(null);
  return <Editor title={title} description={country.name} close={close}>
    <TaskForm submit={mode === 'restore' ? 'Restore flag' : 'Save flag'} disabled={mode === 'library' && !selected} action={async form => {
      const body: { mode: FlagMode; revision: number; reason: string; data?: string; mediaId?: string } = {
        mode, revision: country.revision, reason: formText(form, 'reason'),
      };
      if (mode === 'library') body.mediaId = selected?.id;
      if (mode === 'upload') {
        const file = form.get('flag');
        if (!(file instanceof File) || !file.size || file.size > 3 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
          throw new Error('Choose a PNG, JPEG or WebP flag up to 3 MB.');
        body.data = await readBase64(file);
      }
      await save(`${path}/${country.code}/flag`, body, 'PUT');
      saved();
    }}>
      {mode === 'upload' && <Field label="Flag image (PNG, JPEG or WebP, up to 3 MB)" name="flag" type="file" accept="image/png,image/jpeg,image/webp" required />}
      {mode === 'library' && <FlagLibrary selected={selected} choose={setSelected} />}
      {mode === 'restore' && <p className="live-help">Use the flag from the bundled country reference.</p>}
      {mode !== 'restore' && <p className="live-help">The saved flag is available to the storefront.</p>}
      <Field label="Change reason (optional)" name="reason" maxLength={400} />
    </TaskForm>
  </Editor>;
}

function FlagLibrary({ selected, choose }: { selected: FlagImage | null; choose: (image: FlagImage) => void }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setOffset(0); }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);
  const list = useResource<{ items: FlagImage[]; nextOffset: number | null }>(`${path}/flag-library?` + new URLSearchParams({ q: search, offset: String(offset) }));
  return <div className="country-library">
    <SearchBox label="Search approved Media Library images" placeholder="Filename, product or SKU" value={query} onChange={setQuery} />
    {!list.data || list.error ? <LoadState error={list.error} retry={list.reload} /> : list.data.items.length ? <ul className="country-library-list">
      {list.data.items.map(image => <li key={image.id}><Button className="country-library-image" variant="default" type="button"
        aria-pressed={selected?.id === image.id} onClick={() => choose(image)}>
        <LibraryThumbnail image={image} /><span><strong>{image.filename}</strong><small>{image.name} · {image.sku}</small></span>
      </Button></li>)}
    </ul> : <p className="live-help">No matching approved images.</p>}
    {selected && <p role="status" className="live-help">Selected {selected.filename}</p>}
    {(offset > 0 || list.data?.nextOffset != null) && <div className="country-pager">
      <Button variant="subtle" type="button" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 12))}>Previous</Button>
      <Button variant="subtle" type="button" disabled={list.data?.nextOffset == null} onClick={() => { if (list.data?.nextOffset != null) setOffset(list.data.nextOffset); }}>Next</Button>
    </div>}
  </div>;
}

function LibraryThumbnail({ image }: { image: FlagImage }) {
  const [attempt, setAttempt] = useState(0);
  return attempt < 2 ? <img src={attempt ? image.thumbnail.split('?')[0] : image.thumbnail} alt="" loading="lazy" decoding="async"
    onError={() => setAttempt(value => value + 1)} /> : <Flag size={18} aria-hidden="true" />;
}

const historyLabels: Record<string, string> = { created: 'Country added', updated: 'Country updated', flag_replaced: 'Flag replaced', flag_restored: 'Bundled flag restored' };
const detailLabels: Partial<Record<keyof Country, string>> = { name: 'Name', slug: 'Slug', alpha3: 'ISO alpha-3', numericCode: 'ISO numeric', region: 'Region',
  subregion: 'Subregion', timezones: 'Timezones', currencies: 'Currencies', tlds: 'Domains' };

function historyValue(value: Country[keyof Country] | undefined) {
  if (Array.isArray(value)) return value.map(item => typeof item === 'string' ? item :
    [item.code, item.name, item.symbol, `${item.decimal_digits} decimal digits`].filter(Boolean).join(' · ')).join(', ') || '—';
  return value ? String(value) : '—';
}

function CountryHistory({ code }: { code: string }) {
  const [offset, setOffset] = useState(0);
  const source = useResource<{ items: CountryEvent[]; nextOffset: number | null }>(`${path}/${encodeURIComponent(code)}/history?offset=${offset}`, true);
  const data = source.data;
  return <Panel title="Country activity">
    {(!data || source.error) && <LoadState error={source.error} retry={source.reload} stale={Boolean(data)} />}
    {data && <>
      <GridTable headings={['Change', 'Changed by', 'Time']} empty={data.items.length ? undefined : 'No staff changes recorded.'}>
        {data.items.map(event => {
          const fields = (Object.keys(detailLabels) as (keyof Country)[]).filter(key => JSON.stringify(event.previous?.[key]) !== JSON.stringify(event.current[key]));
          return <tr key={event.id}>
            <td><strong>{historyLabels[event.action] ?? event.action}</strong>{event.reason && <small>{event.reason}</small>}
              {event.action === 'updated' && fields.length > 0 && <details className="country-history-change">
                <summary>View changed fields</summary>
                <dl>{fields.map(key => <div key={key}><dt>{detailLabels[key]}</dt>
                  <dd><span>Before</span> {historyValue(event.previous?.[key])}</dd><dd><span>After</span> {historyValue(event.current[key])}</dd>
                </div>)}</dl>
              </details>}
              {event.action.startsWith('flag_') && event.current.flagSource && <small>{flagNames[event.current.flagSource]}</small>}
            </td>
            <td>{event.actor}</td><td><time dateTime={event.createdAt}>{date.format(new Date(event.createdAt))}</time></td>
          </tr>;
        })}
      </GridTable>
      {(offset > 0 || data.nextOffset != null) && <div className="country-pager">
        <Button variant="default" onClick={() => setOffset(value => Math.max(0, value - 30))} disabled={!offset}><ArrowLeft size={16} aria-hidden="true" /> Previous</Button>
        <Button variant="default" onClick={() => { if (data.nextOffset != null) setOffset(data.nextOffset); }} disabled={data.nextOffset == null}>Next <ArrowRight size={16} aria-hidden="true" /></Button>
      </div>}
    </>}
  </Panel>;
}
