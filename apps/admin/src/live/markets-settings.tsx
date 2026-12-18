import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Globe2, Plus } from 'lucide-react';
import { Button, Checkbox, Dialog, InfoBar, Input, Textarea } from 'tilework-ui';
import { formText, save, useResource } from './api';
import { Editor, Field, GridTable, LoadState, Panel, SelectField, TaskForm } from './kit';
import { marketStates, type MarketOption, type MarketState } from './market-options';
import { amountStep, currencyDigits, decimalAmount, MarketPriceList, marketHref, marketPath, parseMinor } from './market-pricing';
import { MarketPreview, paymentLabels } from './market-preview';
import './markets-settings.css';

type DeliveryRule = {
  service: 'standard' | 'express';
  label: string;
  enabled: boolean;
  feePence: number | null;
  freeThresholdPence: number | null;
  vatBps: number | null;
};
type Market = MarketOption & {
  slug: string;
  countryCode: string;
  currencyDigits: number;
  pricingMode: 'catalogue' | 'price-list';
  priceListName: string;
  taxBps: number | null;
  buyerPolicy: 'public' | 'professional';
  paymentMethods: string[];
  delivery: DeliveryRule[];
  returns: { instructions: string; days: number | null };
  version: number;
  updatedAt: string | null;
  legacy: boolean;
};
type Country = {
  code: string;
  name: string;
  slug: string;
  flagUrl: string | null;
  currencies: { code: string; name: string; symbol: string }[];
};
type Readiness = { ready: boolean; checks: { key: string; label: string; ready: boolean; message: string }[] };
type MarketRecord = { market: Market; readiness: Readiness; availablePaymentMethods: string[] };

const services = [{ key: 'standard', label: 'Standard' }, { key: 'express', label: 'Express' }] as const;
const displayState = (state: MarketState) => marketStates[state] ?? state;
const marketLink = (id: string, section = '') => marketHref + '/' + encodeURIComponent(id) + (section ? '/' + section : '');
const marketEndpoint = (id: string) => marketPath + '/' + encodeURIComponent(id);

function MarketStatus({ state }: { state: MarketState }) {
  return <span className="market-status" data-state={state}>{displayState(state)}</span>;
}

function CountryMark({ country }: { country: Country }) {
  return <span className="market-country-mark">
    {country.flagUrl ? <img alt="" src={country.flagUrl} width={26} height={18} loading="lazy" /> : <Globe2 size={17} aria-hidden="true" />}
  </span>;
}

function CountryPicker({ markets, close, created }: {
  markets: Market[];
  close: () => void;
  created: (market: Market) => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Country>();
  const searchRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const pageSize = 12;
  const params = new URLSearchParams({ q: search, limit: String(pageSize), offset: String(page * pageSize) });
  const resource = useResource<{ items: Country[]; total: number }>('/admin/countries?' + params);
  const existing = new Set(markets.map(market => market.countryCode));
  const countries = resource.data?.items ?? [];
  const total = resource.data?.total ?? 0;
  const isSearching = query.trim() !== search;
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => { if (selected) nameRef.current?.focus(); }, [selected]);
  return <Dialog className="workspace-editor market-picker" open title={selected ? 'Add ' + selected.name : 'Add market'}
    description={selected ? 'Create a draft and then configure its selling rules.' : 'Choose a destination country.'}
    initialFocusRef={searchRef} onOpenChange={open => { if (!open) close(); }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    }}>
    {selected ? <TaskForm submit="Create draft market" disabled={!selected.currencies.length} action={async form => {
      const response = await save<{ market: Market }>(marketPath, {
        countryCode: selected.code,
        name: formText(form, 'name'),
        slug: formText(form, 'slug'),
        currency: formText(form, 'currency'),
      });
      created(response.market);
    }}>
      <div className="market-selected-country"><CountryMark country={selected} /><strong>{selected.name}</strong><small>{selected.code}</small></div>
      <Input ref={nameRef} label="Market name" name="name" defaultValue={selected.name} maxLength={120} required />
      <Field label="Market URL slug" name="slug" defaultValue={selected.slug} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={63} required />
      <SelectField label="Selling currency" name="currency" disabled={!selected.currencies.length}
        defaultValue={selected.currencies.length === 1 ? selected.currencies[0].code : ''}>
        <option value="">Choose currency</option>
        {selected.currencies.map(currency => <option key={currency.code} value={currency.code}>{currency.code} · {currency.name}</option>)}
      </SelectField>
      {!selected.currencies.length && <p className="live-help">
        Add a selling currency in <a className="text-link" href={'#countries/' + encodeURIComponent(selected.code)} onClick={close}>Country Data</a> first.
      </p>}
      <Button variant="subtle" onClick={() => { setSelected(undefined); requestAnimationFrame(() => searchRef.current?.focus()); }}>
        <ArrowLeft size={15} aria-hidden="true" /> Choose another country
      </Button>
    </TaskForm> : <>
      <Input ref={searchRef} type="search" label="Search countries" placeholder="Country name or code" value={query} maxLength={120}
        onChange={event => { setQuery(event.target.value); setPage(0); }} />
      {isSearching ? <p className="live-help" role="status">Searching countries…</p> :
        !resource.data ? <LoadState error={resource.error} retry={resource.reload} /> : countries.length ? <>
        <ul className="market-choice-list" aria-label="Countries">
          {countries.map(country => <li key={country.code}>
            <Button variant="subtle" disabled={existing.has(country.code)} onClick={() => setSelected(country)}>
              <CountryMark country={country} />
              <span><strong>{country.name}</strong><small>{country.code}</small></span>
              <span className="market-choice-end">{existing.has(country.code) ? 'Configured' : <ArrowRight size={16} aria-hidden="true" />}</span>
            </Button>
          </li>)}
        </ul>
        {(page > 0 || total > pageSize) && <div className="market-pagination">
          <Button variant="default" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</Button>
          <span>{page * pageSize + 1}–{page * pageSize + countries.length} of {total}</span>
          <Button variant="default" disabled={(page + 1) * pageSize >= total} onClick={() => setPage(value => value + 1)}>Next</Button>
        </div>}
      </> : <p className="market-empty">No countries match this search.</p>}
    </>}
  </Dialog>;
}

function MarketList() {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const resource = useResource<{ markets: Market[] }>(marketPath, true);
  const search = query.trim().toLowerCase();
  const markets = resource.data?.markets ?? [];
  const results = markets.filter(market => (!state || market.state === state) &&
    (!search || [market.name, market.territory, market.countryCode, market.currency, market.slug].some(value => value.toLowerCase().includes(search))));
  return <Panel title="Markets" tools={<Button variant="primary" disabled={!resource.data || Boolean(resource.error)} onClick={() => setAdding(true)}>
    <Plus size={17} aria-hidden="true" /> Add market
  </Button>}>
    <div className="market-form-layout market-list-controls">
      <Input label="Find a market" type="search" value={query} maxLength={120} placeholder="Market name or code" onChange={event => setQuery(event.target.value)} />
      <SelectField label="Status" required={false} value={state} onChange={event => setState(event.target.value)}>
        <option value="">All statuses</option>
        {Object.entries(marketStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectField>
    </div>
    {resource.error || !resource.data ? <LoadState error={resource.error} retry={resource.reload} stale={Boolean(resource.data)} /> : null}
    {resource.data && <GridTable headings={['Destination', 'Currency', 'Price list', 'Status', 'Action']}
      empty={results.length ? undefined : query || state ? 'No markets match these filters.' : 'No markets have been configured.'}>
      {results.map(market => <tr key={market.id}>
        <td><strong>{market.name}</strong><small className="market-secondary">{market.territory} · {market.locale}</small></td>
        <td>{market.currency}</td>
        <td>{market.priceListName || (market.pricingMode === 'catalogue' ? 'Catalogue prices' : 'Unassigned')}</td>
        <td><MarketStatus state={market.state} /></td>
        <td><a className="tilework-button" data-variant="default" aria-label={'Manage ' + market.name}
          href={marketLink(market.id)}>Manage <ArrowRight size={15} aria-hidden="true" /></a></td>
      </tr>)}
    </GridTable>}
    {adding && <CountryPicker markets={markets} close={() => setAdding(false)} created={market => {
      setAdding(false);
      resource.reload();
      location.hash = marketLink(market.id);
    }} />}
  </Panel>;
}

function RuleReadiness({ readiness }: { readiness: Readiness }) {
  return <Panel title="Opening readiness">
    <ul className="market-readiness">
      {readiness.checks.map(check => <li key={check.key}>
        <span className="market-readiness-mark" data-ready={check.ready}>
          {check.ready ? <Check size={13} aria-hidden="true" /> : <span aria-hidden="true">!</span>}
        </span>
        <span><strong>{check.label}</strong>{check.message && <small>{check.message}</small>}</span>
        <span className="market-ready-state">{check.ready ? 'Ready' : 'Needs attention'}</span>
      </li>)}
    </ul>
  </Panel>;
}

function MarketRules({ record, path, disabled, changed }: {
  record: MarketRecord;
  path: string;
  disabled: boolean;
  changed: () => void;
}) {
  const { market } = record;
  const [currency, setCurrency] = useState(market.currency);
  const [pricingMode, setPricingMode] = useState(market.pricingMode);
  const country = useResource<Country>(market.legacy ? '' : '/admin/countries/' + encodeURIComponent(market.countryCode));
  const digits = currencyDigits(currency);
  const amount = (value: number | null) => decimalAmount(value, market.currencyDigits);
  const methods = [...new Set([...record.availablePaymentMethods, ...market.paymentMethods])];

  return <Panel title="Selling rules">
    <TaskForm submit="Save market rules" disabled={disabled} action={async form => {
      const nextCurrency = formText(form, 'currency').toUpperCase();
      const nextDigits = currencyDigits(nextCurrency);
      const delivery = market.legacy ? market.delivery : services.map(({ key: service, label }) => ({
        service,
        label,
        enabled: form.has(service + '-enabled'),
        feePence: parseMinor(formText(form, service + '-fee'), nextDigits),
        freeThresholdPence: parseMinor(formText(form, service + '-free'), nextDigits),
        vatBps: parseMinor(formText(form, service + '-vat'), 2),
      }));
      const returnDays = formText(form, 'return-days');
      await save(path, {
        version: market.version,
        name: formText(form, 'name'),
        currency: nextCurrency,
        locale: formText(form, 'locale'),
        pricingMode: formText(form, 'pricingMode'),
        priceListName: formText(form, 'priceListName'),
        taxBps: parseMinor(formText(form, 'tax'), 2),
        buyerPolicy: formText(form, 'buyerPolicy'),
        paymentMethods: form.getAll('paymentMethods'),
        delivery,
        returns: { days: returnDays ? Number(returnDays) : null, instructions: formText(form, 'return-instructions') },
        reason: formText(form, 'reason'),
      }, 'PUT');
      changed();
    }}>
      <div className="market-form-layout">
        <Field label="Market name" name="name" defaultValue={market.name} maxLength={120} required />
        <Field label="Storefront locale" name="locale" defaultValue={market.locale} placeholder="en-GB" maxLength={35} required />
        {market.legacy || !country.data?.currencies.length
          ? <Field label="Selling currency" name="currency" value={currency} readOnly />
          : <SelectField label="Selling currency" name="currency" value={currency} onChange={event => setCurrency(event.target.value)}>
              {[...new Set([market.currency, ...country.data.currencies.map(item => item.code)])].map(code =>
                <option key={code} value={code}>{code}</option>)}
            </SelectField>}
        <Field label="Goods tax rate (%)" name="tax" type="number" min="0" max="100" step=".01" defaultValue={decimalAmount(market.taxBps, 2)} />
        <SelectField label="Pricing" name="pricingMode" value={pricingMode}
          onChange={event => setPricingMode(event.target.value === 'price-list' ? 'price-list' : 'catalogue')}>
          {market.legacy && <option value="catalogue">Catalogue prices with market overrides</option>}
          <option value="price-list">Require market price list</option>
        </SelectField>
        <Field label="Price list name" name="priceListName" defaultValue={market.priceListName} required={pricingMode === 'price-list'} maxLength={120} />
        <SelectField label="Purchase eligibility" name="buyerPolicy" defaultValue={market.buyerPolicy}>
          <option value="public">Consumers and verified professionals</option>
          <option value="professional">Verified professionals only</option>
        </SelectField>
      </div>
      <fieldset className="market-rule-section">
        <legend>Payment methods</legend>
        {!methods.length && <p className="live-help">There are no payment methods connected to this environment.</p>}
        <div className="market-payment-options">
          {methods.map(method => <label key={method} className="check-field">
            <Checkbox name="paymentMethods" value={method} defaultChecked={market.paymentMethods.includes(method)} />
            {paymentLabels[method] ?? method}{!record.availablePaymentMethods.includes(method) && ' · Unavailable'}
          </label>)}
        </div>
      </fieldset>
      <fieldset className="market-rule-section">
        <legend>Delivery</legend>
        {market.legacy ? <p className="live-help">Review this destination’s rates in <a className="text-link" href="#settings/delivery">Delivery settings</a>.</p> :
          <div className="market-form-layout market-service-layout">
            {services.map(({ key, label }) => {
              const rule = market.delivery.find(item => item.service === key);
              return <section key={key} className="market-service" aria-labelledby={'market-service-' + key}>
                <h3 id={'market-service-' + key}>{label}</h3>
                <label className="check-field"><Checkbox name={key + '-enabled'} defaultChecked={rule?.enabled} /> Available at checkout</label>
                <Field label={'Gross fee (' + currency + ')'} name={key + '-fee'} type="number" min="0" step={amountStep(digits)} defaultValue={amount(rule?.feePence ?? null)} />
                <Field label={'Free delivery from (' + currency + ')'} name={key + '-free'} type="number" min="0" step={amountStep(digits)} defaultValue={amount(rule?.freeThresholdPence ?? null)} />
                <Field label="Delivery tax rate (%)" name={key + '-vat'} type="number" min="0" max="100" step=".01" defaultValue={decimalAmount(rule?.vatBps ?? null, 2)} />
              </section>;
            })}
          </div>}
      </fieldset>
      <fieldset className="market-rule-section">
        <legend>Returns</legend>
        <Field label="Return window (days)" name="return-days" type="number" min="0" max="730" step="1" defaultValue={market.returns.days ?? ''} />
        <Textarea label="Return instructions" name="return-instructions" rows={4} maxLength={3000} defaultValue={market.returns.instructions} />
      </fieldset>
      <Field label="Change reason" name="reason" required maxLength={500} />
    </TaskForm>
  </Panel>;
}

function MarketDetail({ id, section }: { id: string; section: string }) {
  const path = marketEndpoint(id);
  const source = useResource<MarketRecord>(path, true);
  const [changing, setChanging] = useState(false);
  const [notice, setNotice] = useState('');
  const record = source.data;
  if (!record) return <div className="live-stack"><a className="text-link" href={marketHref}>Back to markets</a>
    <LoadState error={source.error} retry={source.reload} /></div>;
  const { market, readiness } = record;
  const nextState = market.state === 'open' ? 'paused' : 'open';
  const changeLabel = nextState === 'paused' ? 'Pause market' : market.state === 'paused' ? 'Resume market' : 'Open market';
  return <div className="market-detail live-stack">
    <section className="market-header panel" aria-label="Market details">
      <a href={marketHref} className="market-back text-link"><ArrowLeft size={15} aria-hidden="true" /> All markets</a>
      <div className="market-header-main">
        <div><h2>{market.name}</h2><p>{market.territory} · {market.currency} · {market.locale}</p></div>
        <MarketStatus state={market.state} />
        <Button variant={market.state === 'open' ? 'default' : 'primary'} onClick={() => setChanging(true)}
          disabled={Boolean(source.error) || (nextState === 'open' && !readiness.ready)}>{changeLabel}</Button>
      </div>
      {market.state !== 'open' && !readiness.ready && <p className="live-help">Complete opening readiness before accepting orders.</p>}
      <nav className="market-tabs" aria-label="Market sections">
        <a href={marketLink(id)} aria-current={section === '' ? 'page' : undefined}>Rules and readiness</a>
        <a href={marketLink(id, 'prices')} aria-current={section === 'prices' ? 'page' : undefined}>Price list</a>
        <a href={marketLink(id, 'preview')} aria-current={section === 'preview' ? 'page' : undefined}>Preview</a>
      </nav>
    </section>
    {source.error && <LoadState error={source.error} retry={source.reload} stale />}
    {notice && <InfoBar severity="success">{notice}</InfoBar>}
    {!section && <>
      <RuleReadiness readiness={readiness} />
      <MarketRules key={market.version} record={record} path={path} disabled={Boolean(source.error)} changed={() => {
        setNotice('Market rules saved.');
        source.reload();
      }} />
    </>}
    {section === 'prices' && <MarketPriceList key={market.version} market={market} onPriceChanged={source.reload} />}
    {section === 'preview' && <MarketPreview market={market} path={path} availablePaymentMethods={record.availablePaymentMethods} />}
    {changing && <Editor title={changeLabel} description={market.name} close={() => setChanging(false)}>
      <p className="market-state-explanation">{nextState === 'paused'
        ? 'New purchases will stop for this market. Staff can continue to manage existing orders.'
        : 'Eligible customers will be able to browse and buy approved products in this market.'}</p>
      <TaskForm submit={changeLabel} action={async form => {
        await save(path + '/status', { version: market.version, state: nextState, reason: formText(form, 'reason') });
        setNotice(market.name + (nextState === 'open' ? ' is open.' : ' is paused.'));
        setChanging(false);
        source.reload();
      }}><Field label="Change reason" name="reason" required maxLength={500} /></TaskForm>
    </Editor>}
  </div>;
}

export function MarketsSettings({ route }: { route: string }) {
  const [settings, view, id, tab] = route.replace(/^#/, '').split(/[/?]/);
  const matched = settings === 'settings' && view === 'markets' ? id : '';
  let marketId = '';
  try { marketId = decodeURIComponent(matched || ''); }
  catch { /* An incomplete market link still opens the list. */ }
  return marketId ? <MarketDetail key={marketId} id={marketId} section={tab === 'prices' || tab === 'preview' ? tab : ''} /> : <MarketList />;
}
