import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button, Input } from 'tilework-ui';
import type { StaffProduct } from '@silver-medical/contracts';
import { api, formText, save, useResource } from './api';
import { Editor, Field, GridTable, LoadState, Panel, TaskForm } from './kit';
import { marketStates, type MarketState } from './market-options';

export const marketPath = '/admin/markets';
export const marketHref = '#settings/markets';
export type Currency = { currency: string; currencyDigits: number };
type SkuPrice = {
  marketId: string;
  marketName: string;
  territory: string;
  currency: string;
  currencyDigits?: number;
  state: MarketState;
  pricePence: number | null;
  version: number;
};

export function currencyDigits(currency: string) {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2; }
  catch { return 2; }
}

export function currencyAmount(value: number | null, info: Currency) {
  if (value === null) return '—';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: info.currency }).format(value / (10 ** info.currencyDigits));
}

export function decimalAmount(value: number | null, digits: number) {
  return value === null ? '' : (value / (10 ** digits)).toFixed(digits);
}

export function amountStep(digits: number) {
  return (1 / (10 ** digits)).toFixed(digits);
}

export function parseMinor(value: string, digits: number) {
  if (!value) return null;
  const match = /^(\d+)(?:\.(\d*))?$/.exec(value.startsWith('.') ? '0' + value : value);
  const fraction = match?.[2]?.replace(/0+$/, '') ?? '';
  const units = Number((match?.[1] ?? '') + fraction.padEnd(digits, '0'));
  if (!match || fraction.length > digits || !Number.isSafeInteger(units)) {
    throw new Error(digits ? 'Enter an amount with up to ' + digits + ' decimal places.' : 'Enter a whole amount.');
  }
  return units;
}

const skuPricesPath = (sku: string) => '/admin/products/' + encodeURIComponent(sku) + '/market-prices';

function UpdatePrice({ sku, market, close, changed }: {
  sku: string; market: SkuPrice; close: () => void; changed: () => void;
}) {
  const digits = market.currencyDigits ?? currencyDigits(market.currency);
  return <Editor title={'Market price · ' + market.marketName} description={sku} close={close}>
    <TaskForm submit="Save price" action={async (form) => {
      await save(skuPricesPath(sku) + '/' + encodeURIComponent(market.marketId), {
        version: market.version,
        pricePence: parseMinor(formText(form, 'price'), digits),
        reason: formText(form, 'reason'),
      }, 'PUT');
      close();
      changed();
    }}>
      <Field label={'Unit price (' + market.currency + ')'} name="price" type="number" step={amountStep(digits)}
        min="0" defaultValue={decimalAmount(market.pricePence, digits)} />
      <p className="live-help">Clear the amount to remove this price.</p>
      <Field label="Change reason" name="reason" maxLength={500} required />
    </TaskForm>
  </Editor>;
}

export function ProductMarketPrices({ sku }: { sku: string }) {
  const resource = useResource<{ prices: SkuPrice[] }>(skuPricesPath(sku), true);
  const [selected, setSelected] = useState<SkuPrice>();
  const [message, setMessage] = useState('');
  return <Panel title="Market prices">
    {resource.error || !resource.data ? <LoadState error={resource.error} retry={resource.reload} stale={Boolean(resource.data)} /> : null}
    {message && <p className="live-message" role="status">{message}</p>}
    {resource.data && <GridTable headings={['Market', 'Status', 'Currency', 'Unit price', 'Action']}
      empty={resource.data.prices.length ? undefined : 'No markets configured.'}>
      {resource.data.prices.map(market => <tr key={market.marketId}>
        <td><strong>{market.marketName}</strong></td><td>{marketStates[market.state]}</td><td>{market.currency}</td>
        <td>{market.pricePence === null ? 'No price set' : currencyAmount(market.pricePence, {
          currency: market.currency, currencyDigits: market.currencyDigits ?? currencyDigits(market.currency),
        })}</td>
        <td><Button variant="default" disabled={Boolean(resource.error)} aria-label={'Edit price for ' + market.marketName}
          onClick={() => { setSelected(market); setMessage(''); }}>Edit price</Button></td>
      </tr>)}
    </GridTable>}
    {selected && <UpdatePrice sku={sku} market={selected} close={() => setSelected(undefined)} changed={() => {
      resource.reload();
      setMessage('Market price saved.');
    }} />}
  </Panel>;
}

type PriceListMarket = Currency & {
  id: string;
  name: string;
  territory: string;
  state: MarketState;
  pricingMode: 'catalogue' | 'price-list';
  priceListName: string;
};
type PriceRow = { sku: string; name: string; pricePence: number; version: number };

function AddPrice({ marketId, close, select }: {
  marketId: string;
  close: () => void;
  select: (product: Pick<StaffProduct, 'sku' | 'name'>, price: SkuPrice) => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const products = useResource<{ items: StaffProduct[] }>(search ? '/admin/products?' + new URLSearchParams({ q: search, limit: '16' }) : '');
  return <Editor title="Choose product" close={close}>
    <div className="market-inline-search">
      <Input aria-label="Product name or SKU" type="search" value={query} maxLength={200}
        placeholder="Product name or SKU" onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setSearch(query.trim()); } }} />
      <Button disabled={!query.trim()} onClick={() => setSearch(query.trim())}>Search products</Button>
    </div>
    {error && <p className="live-error" role="alert">{error}</p>}
    {search ? products.data ? products.data.items.length ? <ul className="market-choice-list" aria-label="Matching products">
      {products.data.items.map(product => <li key={product.sku}><Button variant="subtle" disabled={Boolean(pending)} onClick={async () => {
        setPending(product.sku);
        setError('');
        try {
          const response = await api<{ prices: SkuPrice[] }>(skuPricesPath(product.sku));
          const price = response.prices.find(item => item.marketId === marketId);
          if (!price) throw new Error('Could not find this market for the selected product.');
          select(product, price);
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Could not load the product price.');
        } finally { setPending(''); }
      }}>
        <span><strong>{product.name}</strong><small>{product.sku}</small></span>
        <span>{pending === product.sku ? 'Loading…' : 'Choose'}</span>
      </Button></li>)}
    </ul> : <p className="live-help">No products match this search.</p> : <LoadState error={products.error} retry={products.reload} />
    : <p className="live-help">Find a product by its name or SKU.</p>}
  </Editor>;
}

export function MarketPriceList({ market, onPriceChanged }: { market: PriceListMarket; onPriceChanged: () => void }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<{ sku: string; price: SkuPrice }>();
  const [message, setMessage] = useState('');
  const params = new URLSearchParams({ q: search, limit: '24', offset: String(page * 24) });
  const source = useResource<{ items: PriceRow[]; total: number }>(marketPath + '/' + encodeURIComponent(market.id) + '/prices?' + params, true);
  function find() { setSearch(query.trim()); setPage(0); }
  function select(sku: string, version: number, pricePence: number | null) {
    setMessage('');
    setSelected({ sku, price: { marketId: market.id, marketName: market.name, territory: market.territory,
      currency: market.currency, currencyDigits: market.currencyDigits, state: market.state, version, pricePence } });
  }
  return <Panel title={market.priceListName || 'Market price list'}
    tools={<Button variant="primary" onClick={() => setAdding(true)}>Add product price</Button>}>
    <p className="live-help">{market.pricingMode === 'catalogue'
      ? 'This market uses catalogue prices when there is no market price.'
      : 'Products need a price in this list before customers can buy them here.'}</p>
    <div className="market-inline-search">
      <Input aria-label="Filter price list" type="search" value={query} maxLength={200} placeholder="Product name or SKU"
        onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); find(); } }} />
      <Button disabled={!query.trim() && !search} onClick={find}>Search price list</Button>
    </div>
    {message && <p className="live-message" role="status">{message}</p>}
    {source.error || !source.data ? <LoadState error={source.error} retry={source.reload} stale={Boolean(source.data)} /> : null}
    {source.data && <>
      <GridTable headings={['Product', 'Market price', 'Action']}
        empty={source.data.items.length ? undefined : search ? 'No prices match this search.' : 'No product prices have been added.'}>
        {source.data.items.map(row => <tr key={row.sku}>
          <td><strong>{row.name}</strong><small className="market-secondary">{row.sku}</small></td>
          <td>{currencyAmount(row.pricePence, market)}</td>
          <td><Button variant="default" disabled={Boolean(source.error)} aria-label={'Edit price for ' + row.sku}
            onClick={() => select(row.sku, row.version, row.pricePence)}><Pencil size={15} aria-hidden="true" /> Edit</Button></td>
        </tr>)}
      </GridTable>
      {(page > 0 || source.data.total > 24) && <div className="market-pagination">
        <Button variant="default" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</Button>
        <span>Page {page + 1}</span>
        <Button variant="default" disabled={(page + 1) * 24 >= source.data.total} onClick={() => setPage(value => value + 1)}>Next</Button>
      </div>}
    </>}
    {adding && <AddPrice marketId={market.id} close={() => setAdding(false)} select={(product, price) => {
      setAdding(false);
      select(product.sku, price.version, price.pricePence);
    }} />}
    {selected && <UpdatePrice sku={selected.sku} market={selected.price} close={() => setSelected(undefined)} changed={() => {
      source.reload();
      onPriceChanged();
      setMessage('Market price saved.');
    }} />}
  </Panel>;
}
