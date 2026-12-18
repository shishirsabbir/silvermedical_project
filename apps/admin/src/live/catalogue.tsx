import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronLeft, ChevronRight, FileUp, Image, Plus } from 'lucide-react';
import type { StaffProduct as Product } from '@silver-medical/contracts';
import type { TaxonomyNode } from '@silver-medical/contracts/taxonomy';
import { TaxonomyIcon } from '@silver-medical/ui/taxonomy-icon';
import { Checkbox, Badge, Button as ActionButton, Input, Menu, Select, type MenuItem } from 'tilework-ui';
import { ActionLink, Editor, Field, GridTable, LoadState, SelectField, Tag, TaskForm } from './kit';
import { formText, money, save, saveIntent, useResource } from './api';
import { readBase64 } from './editor-images';
import { editProductHref, canManageProducts, newProductHref, readProductPage, withCatalogueReturn } from './product-routes';
import { staffThumbnail } from './product-images';
import { TaxonomyPicker, useTaxonomy } from './taxonomy-controls';
import './catalogue.css';
import { MarketCheckboxes } from './market-options';

const productPath = (sku: string) => '/admin/products/' + encodeURIComponent(sku);
type Modal = { kind: 'import' } | { kind: 'review' | 'receipt' | 'assets'; item: Product };

function Review({ item, done }: { item: Product; done: () => void }) {
  const [status, setStatus] = useState(item.status);
  const history = useResource<{
    items: { id: string; status: string; reason: string; createdAt: string; evidenceRef: string }[];
  }>(productPath(item.sku) + '/reviews');
  const media = useResource<{ items: Asset[] }>('/admin/media?sku=' + encodeURIComponent(item.sku));
  return (
    <div className="live-stack">
      <TaskForm
        submit="Record decision"
        action={async (f) => {
          await save(productPath(item.sku) + '/review', {
            status,
            version: item.version,
            reason: formText(f, 'reason'),
            evidenceRef: formText(f, 'evidence'),
            territories: f.getAll('territories'),
            providers: f.getAll('providers'),
            feedApproved: f.has('feed'),
            approvePreparedScope: f.has('approvePreparedScope'),
          });
          done();
        }}
      >
        <p className="live-help">
          {item.sku} · {item.pack} · {money(item.pricePence)}
        </p>
        <div className="live-field">
          <Select label="Decision" aria-label="Decision" value={status} onChange={(e) => setStatus(e.target.value)}>
            {['draft', 'approved', 'held', 'archived'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </div>
        <Field
          label="Evidence reference"
          list="attached-evidence"
          name="evidence"
          defaultValue={item.evidenceRef}
          required={status === 'approved'}
        />
        <datalist id="attached-evidence">
          {media.data?.items
            .filter((a) => a.kind === 'evidence')
            .map((a) => (
              <option key={a.id} value={'media:' + a.id}>
                {a.filename}
              </option>
            ))}
        </datalist>
        <Field label="Decision reason" name="reason" required />
        {item.catalogue && status==='approved' && <label className="check-field">
          <Checkbox name="approvePreparedScope" /> I reviewed the prepared listing, supplier lane, evidence and image rights for the selected markets
        </label>}
        <fieldset className="choice-set">
          <legend>Eligible destinations</legend>
          <MarketCheckboxes name="territories" selected={item.territories} />
        </fieldset>
        <fieldset className="choice-set">
          <legend>Approved payment routes</legend>
          {['local', 'paypal', 'revolut'].map((v) => (
            <label className="check-field" key={v}>
              <Checkbox name="providers" value={v} defaultChecked={item.providers.includes(v)} />
              {v === 'local' ? 'Local test payment' : v === 'paypal' ? 'PayPal' : 'Revolut'}
            </label>
          ))}
        </fieldset>
        <label className="check-field">
          <Checkbox name="feed" defaultChecked={item.feedApproved} />
          Eligible for product feed
        </label>
      </TaskForm>
      {history.data ? (
        <details>
          <summary>Previous decisions ({history.data.items.length})</summary>
          <GridTable headings={['Date', 'Decision', 'Reason / evidence']}>
            {history.data.items.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.createdAt).toLocaleDateString('en-GB')}</td>
                <td>
                  <Tag value={r.status} />
                </td>
                <td>
                  {r.reason}
                  <small>{r.evidenceRef}</small>
                </td>
              </tr>
            ))}
          </GridTable>
        </details>
      ) : (
        <LoadState error={history.error} retry={history.reload} />
      )}
    </div>
  );
}

export function Receipt({ sku, done }: { sku: string; done: () => void }) {
  const [enteredSku,setEnteredSku] = useState(sku);
  const resolved = enteredSku.trim().toUpperCase();
  const record = useResource<Product>(resolved ? productPath(resolved) : '');
  const product = record.data?.sku===resolved ? record.data : undefined;
  const policy = product?.receiving ?? product?.catalogue?.skus[0].inventoryPolicy;
  const lanes = product?.receiving?.lanes ?? product?.catalogue?.supplyLanes?.filter(lane=>lane.status==='approved') ?? [];
  return (
    <TaskForm
      submit="Record receipt"
      action={async (f) => {
        const expiry = formText(f, 'expiry'),
          serial = formText(f, 'serial');
        if (serial && Number(f.get('quantity')) !== 1) throw Error('Use one unit per serial number.');
        await saveIntent('/admin/receipts', {
          sku: formText(f, 'sku'),
          quantity: Number(f.get('quantity')),
          lot: formText(f, 'lot'),
          location: formText(f, 'location'),
          ...(expiry ? { expiry } : {}),
          ...(serial ? { serial } : {}),
          ...(formText(f,'supplyLane') ? { supplyLane: formText(f,'supplyLane') } : {}),
        });
        done();
      }}
    >
      <Field label="SKU" name="sku" value={enteredSku} onChange={event=>setEnteredSku(event.target.value)} readOnly={!!sku} required />
      <div className="field-grid">
        <Field label="Units received" type="number" name="quantity" min="1" step="1" required />
        <Field label="Lot reference" name="lot" required />
        <Field label="Location" name="location" required />
        <Field label="Serial number, if applicable" name="serial" required={policy?.tracking.includes('serial')} />
        <Field label="Expiry, if applicable" type="date" name="expiry" required={policy?.expiryTracking} />
        {policy && <SelectField key={resolved} label="Supply lane" name="supplyLane" defaultValue={lanes.length===1?lanes[0].id:''}>
          <option value="">{lanes.length ? 'Choose approved supply lane' : 'No approved supply lane'}</option>
          {lanes.map(lane=><option key={lane.id} value={lane.id}>{String(lane.supplierCode ?? lane.id)}</option>)}
        </SelectField>}
      </div>
    </TaskForm>
  );
}

interface ImportResult {
  rows: { sku: string; message: string; status: string; row: number }[];
  created: number;
}
function Importer({ done }: { done: () => void }) {
  const [csv, setCsv] = useState('');
  const [format, setFormat] = useState<'csv'|'json'>('csv');
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const template = 'sku,slug,name,department,pack,pricePence';
  if (result)
    return (
      <div className="live-stack">
        <p role="status">
          {result.created} {result.created === 1 ? 'draft' : 'drafts'} created.
        </p>
        <ul>
          {result.rows.map((row) => (
            <li key={row.row}>
              Row {row.row} · {row.sku} · {row.message}
            </li>
          ))}
        </ul>
        <ActionButton variant="danger" className="workspace-dismiss" onClick={done}>Close import</ActionButton>
      </div>
    );
  return (
    <TaskForm
      submit={preview ? 'Import valid drafts' : format==='csv' ? 'Preview CSV' : 'Validate catalogue'}
      disabled={!csv.trim() || (!!preview && !preview.rows.some((r) => r.status === 'valid'))}
      action={async () => {
        let payload: unknown = { csv, dryRun: !preview };
        if (format==='json') {
          try { payload={catalogue:JSON.parse(csv),dryRun:!preview}; }
          catch { throw Error('Enter a valid catalogue JSON file.'); }
        }
        const res = await save<ImportResult>(format==='csv'?'/admin/imports':'/admin/imports/catalogue',payload);
        if (!preview) setPreview(res);
        else setResult(res);
      }}
    >
      <div className="live-field">
        <Select label="Import format" aria-label="Import format" value={format} onChange={event=>{
          setFormat(event.target.value==='json'?'json':'csv');setPreview(null);setCsv('');
        }}>
          <option value="csv">CSV drafts</option><option value="json">Catalogue JSON v1</option>
        </Select>
      </div>
      <label className="live-field">
        {format==='csv'?'CSV file':'Catalogue JSON file'}
        <input
          type="file"
          accept={format==='csv'?'.csv,text/csv':'.json,application/json'}
          key={format}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) {
              setCsv(await file.text());
              setPreview(null);
            }
          }}
        />
      </label>
      <label className="live-field">
        {format==='csv'?'CSV content':'Catalogue JSON'}
        <textarea
          value={csv}
          rows={6}
          placeholder={format==='csv'?template:'Catalogue schema 1.0.0'}
          onChange={(e) => {
            setCsv(e.target.value);
            setPreview(null);
          }}
        />
      </label>
      {preview && (
        <div className="import-preview" role="status">
          <p>{preview.rows.length} rows reviewed</p>
          <ul>
            {preview.rows.map((row) => (
              <li key={row.row}>
                Row {row.row} · {row.sku} · {row.status}
                {row.message && ' · ' + row.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </TaskForm>
  );
}

interface Asset {
  id: string;
  sku: string;
  kind: string;
  filename: string;
  url?: string;
  withdrawn?: boolean;
}
function Assets({ item, refresh }: { item: Product; refresh: () => void }) {
  const media = useResource<{ items: Asset[] }>('/admin/media?sku=' + encodeURIComponent(item.sku));
  const [withdraw, setWithdraw] = useState<Asset | null>(null);
  const documents = media.data?.items.filter((asset) => asset.kind !== 'image') ?? [];
  return (
    <div className="live-stack">
      {media.data ? (
        <GridTable headings={['File', 'Use']} empty={documents.length ? undefined : 'No documents attached.'}>
          {documents.map((a) => (
            <tr key={a.id}>
              <td>
                {a.url ? (
                  <a href={a.url} target="_blank" rel="noreferrer">
                    {a.filename}
                  </a>
                ) : (
                  a.filename
                )}
              </td>
              <td>
                {a.kind}
                {a.kind === 'evidence' && (
                  <small>
                    Review reference <code>media:{a.id}</code>
                  </small>
                )}
                {a.kind === 'document' &&
                  (a.withdrawn ? (
                    <small>Withdrawn</small>
                  ) : (
                    <button className="text-action" onClick={() => setWithdraw(a)}>
                      Withdraw leaflet
                    </button>
                  ))}
              </td>
            </tr>
          ))}
        </GridTable>
      ) : (
        <LoadState error={media.error} retry={media.reload} />
      )}
      {withdraw && (
        <TaskForm
          submit="Confirm withdrawal"
          action={async (f) => {
            await save('/admin/media/' + encodeURIComponent(withdraw.id) + '/withdraw', {
              reason: formText(f, 'reason'),
            });
            setWithdraw(null);
            media.reload();
            refresh();
          }}
        >
          <p>Withdraw {withdraw.filename} from the product listing.</p>
          <Field label="Withdrawal reason" name="reason" required />
          <button type="button" className="text-action" onClick={() => setWithdraw(null)}>
            Cancel withdrawal
          </button>
        </TaskForm>
      )}
      <TaskForm
        submit="Upload attachment"
        success="Attachment uploaded."
        action={async (f) => {
          const file = f.get('file');
          if (!(file instanceof File) || !file.size) throw new Error('Choose a file.');
          if (file.size > 4 * 1024 * 1024) throw new Error('Select a file of 4 MiB or less.');
          await save('/admin/media', {
            sku: item.sku,
            kind: formText(f, 'kind'),
            filename: file.name,
            data: await readBase64(file),
          });
          media.reload();
          refresh();
        }}
      >
        <SelectField label="Attachment type" name="kind">
          <option value="evidence">Private evidence</option>
          <option value="document">Customer PDF leaflet</option>
        </SelectField>
        <Field label="PDF file (up to 4 MiB)" type="file" accept="application/pdf" name="file" required />
      </TaskForm>
    </div>
  );
}

const publicationStates = [
  { value: 'approved', label: 'Approved' },
  { value: 'draft', label: 'Draft' },
  { value: 'held', label: 'On hold' },
  { value: 'archived', label: 'Archived' },
];
const directions = { Product: ['az', 'za'], Price: ['low', 'high'], Stock: ['stock-low', 'stock-high'] } as const;
const pageSizes = [8, 16, 32, 64];
const quantity = new Intl.NumberFormat('en-GB');
const packKey = (value: string) => value.trim().toLowerCase().replace(/\s*&\s*/g, ' and ');

function CatalogueRow({ item, classification, canEdit, canReceive, list, open }: {
  item: Product;
  classification?: TaxonomyNode;
  canEdit: boolean;
  canReceive: boolean;
  list: string;
  open: (modal: Modal) => void;
}) {
  const thumbnail = staffThumbnail(item, canEdit);
  const stockState = item.stock === 0 ? 'out' : item.stock <= 5 ? 'low' : 'in';
  const variantInPack = item.pack.split('·').some((part) => packKey(part) === packKey(item.variant));
  const packDetails = [item.pack, !variantInPack && item.variant].filter(Boolean).join(' · ');
  const edit = editProductHref(item.sku, false, list);
  const menu: MenuItem[] = [];
  if (canEdit) {
    menu.push(
      { id: 'images', label: 'Product images', onClick: () => { location.hash = editProductHref(item.sku, true, list); } },
      { id: 'review', label: 'Review status', onClick: () => open({ kind: 'review', item }) },
    );
  }
  if (canReceive) menu.push({ id: 'receipt', label: 'Receive stock', onClick: () => open({ kind: 'receipt', item }) });
  if (canEdit) menu.push({ id: 'files', label: 'Product files', onClick: () => open({ kind: 'assets', item }) });
  return (
    <tr role="row" className="catalogue-row">
      <td role="cell" className="catalogue-identity">
        <div className="catalogue-product-identity">
          <span className="catalogue-thumb" aria-hidden="true">
            <Image size={18} />
            {thumbnail && <img key={thumbnail} src={thumbnail} width={44} height={44}
              loading="lazy" alt="" onError={(event) => { event.currentTarget.hidden = true; }} />}
          </span>
          <div className="catalogue-product-copy">
            {canEdit ? <a href={edit}>{item.name}</a> : <strong>{item.name}</strong>}
            <small><span className="catalogue-sku">{item.sku}</span>{packDetails && ' · ' + packDetails}</small>
            {classification && <small className="catalogue-classification">
              <TaxonomyIcon name={classification.icon} size={13} />{classification.name}
            </small>}
          </div>
        </div>
      </td>
      <td role="cell" className="catalogue-price">
        <span className="catalogue-cell-label">Price</span>
        <strong>{money(item.pricePence)}</strong>
      </td>
      <td role="cell" className="catalogue-stock">
        <span className="catalogue-cell-label">Stock</span>
        <strong>{quantity.format(item.stock)}</strong>
        <small data-stock={stockState}>{{ in: 'In stock', low: 'Low stock', out: 'Out of stock' }[stockState]}</small>
      </td>
      <td role="cell" className="catalogue-publication">
        <span className="catalogue-cell-label">Publication</span>
        <Badge className="catalogue-badge" data-state={item.status}>
          {publicationStates.find(({ value }) => value === item.status)?.label ?? item.status}
        </Badge>
      </td>
      {menu.length > 0 && <td role="cell" className="catalogue-actions">
        <div className="catalogue-row-actions">
          {canEdit && <a className="tilework-button" data-variant="default" href={edit} aria-label={'Edit ' + item.sku}>Edit</a>}
          <Menu className="catalogue-more" variant="default" label="⋯"
            aria-label={'More actions for ' + item.sku} items={menu} />
        </div>
      </td>}
    </tr>
  );
}

function readList(hash: string) {
  const [route, search] = hash.split('?');
  const params = new URLSearchParams(search);
  const legacyClassification = /^#catalogue\/classification\/([a-z0-9-]{1,80})$/.exec(route)?.[1] ?? '';
  const legacyQuery = () => {
    try {
      return legacyClassification ? '' : decodeURIComponent(route.split('/')[1] || '');
    } catch {
      return '';
    }
  };
  const status = params.get('status') ?? '';
  const sort = params.get('sort') ?? '';
  const page = Number(params.get('page')) - 1;
  const size = Number(params.get('size'));
  return {
    query: (params.get('q') ?? legacyQuery()).slice(0, 200),
    classification: (params.get('taxonomy') ?? legacyClassification).slice(0, 80),
    status: publicationStates.some(state => state.value === status) ? status : '',
    sort: Object.values(directions).some(values => values.some(value => value === sort)) ? sort : 'featured',
    page: Number.isSafeInteger(page) && page >= 0 && page < 150000 ? page : 0,
    size: pageSizes.includes(size) ? size : pageSizes[0],
    review: (params.get('review') ?? '').slice(0, 80),
  };
}

export function Catalogue({ role }: { role: string }) {
  const [initial] = useState(() => readList(location.hash));
  const [query, setQuery] = useState(initial.query);
  const [classification, setClassification] = useState(initial.classification);
  const [status, setStatus] = useState(initial.status);
  const [sort, setSort] = useState(initial.sort);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState(initial.size);
  const [review, setReview] = useState(initial.review);
  const [searchValue, setSearchValue] = useState(initial.query.trim());
  const [modal, setModal] = useState<Modal | null>(null);
  const canEdit = canManageProducts(role);
  const canReceive = role === 'admin' || role === 'warehouse';
  const hasActions = canEdit || canReceive;
  const listParams = new URLSearchParams();
  if (query.trim()) listParams.set('q', query.trim());
  if (classification) listParams.set('taxonomy', classification);
  if (status) listParams.set('status', status);
  if (sort !== 'featured') listParams.set('sort', sort);
  if (page > 0) listParams.set('page', String(page + 1));
  if (pageSize !== pageSizes[0]) listParams.set('size', String(pageSize));
  const list = '#catalogue' + (listParams.size ? '?' + listParams : '');
  const add = withCatalogueReturn(newProductHref, list);
  if (review) listParams.set('review', review);
  const listUrl = '#catalogue' + (listParams.size ? '?' + listParams : '');
  const params = new URLSearchParams({
    q: searchValue, taxonomy: classification, status, sort, limit: String(pageSize), offset: String(page * pageSize),
  });
  const source = useResource<{ items: Product[]; total: number }>('/admin/products?' + params, true);
  const judgement = useResource<Product>(canEdit && review ? productPath(review) : '');
  const taxonomy = useTaxonomy();
  const taxonomyById = new Map(taxonomy.nodes.map(node => [node.id, node]));
  const search = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);
  const total = source.data?.total ?? 0;
  const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const hasFilters = Boolean(query || classification || status);

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearchValue(query.trim()); }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (location.hash.startsWith('#catalogue') && !readProductPage(location.hash) && location.hash !== listUrl) {
      history.replaceState(history.state, '', listUrl);
    }
  }, [listUrl]);

  useEffect(() => {
    function navigate() {
      if (!location.hash.startsWith('#catalogue') || readProductPage(location.hash)) return;
      const state = readList(location.hash);
      setQuery(state.query); setSearchValue(state.query.trim()); setClassification(state.classification);
      setStatus(state.status); setSort(state.sort); setPage(state.page); setPageSize(state.size); setReview(state.review);
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    if (source.data && query.trim() === searchValue && page > lastPage) setPage(lastPage);
  }, [source.data, page, lastPage, query, searchValue]);

  useEffect(() => {
    if (!modal && opener.current && !opener.current.isConnected && document.activeElement === document.body) {
      search.current?.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [modal, source.data]);

  function open(next: Modal) {
    opener.current = document.activeElement;
    setModal(next);
  }

  function done() {
    setModal(null);
    setReview('');
    source.reload();
    taxonomy.reload();
  }

  function changeSort(value: string) {
    setSort(value);
    setPage(0);
  }

  function clearFilters() {
    setQuery('');
    setSearchValue('');
    setClassification('');
    setStatus('');
    setPage(0);
    search.current?.focus();
  }

  const rows = source.data?.items ?? [];
  const loading = query.trim() !== searchValue || (!source.data && !source.error);
  return (
    <>
      <header className="staff-page-heading catalogue-heading">
        <h1>Product catalogue</h1>
        {canEdit && (
          <div className="button-row">
            <ActionButton variant="default" onClick={() => open({ kind: 'import' })}>
              <FileUp aria-hidden="true" />
              Import CSV
            </ActionButton>
            <ActionLink href={add}><Plus size={17} aria-hidden="true" />Add product</ActionLink>
          </div>
        )}
      </header>
      <section className="catalogue-panel panel" aria-label="Catalogue records">
        <div className="catalogue-filters">
          <Input ref={search} type="search" label="Search catalogue" placeholder="Product name or SKU"
            maxLength={200} value={query} onChange={(event) => {
              setQuery(event.target.value); setPage(0);
            }} />
          <Select label="Publication status" aria-label="Publication status" value={status}
            onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
            <option value="">All statuses</option>
            {publicationStates.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <div className="catalogue-sort-select">
            <Select label="Sort by" aria-label="Sort by" value={sort} onChange={(event) => changeSort(event.target.value)}>
              <option value="featured">Default order</option>
              <option value="az">Product A–Z</option><option value="za">Product Z–A</option>
              <option value="low">Price low to high</option><option value="high">Price high to low</option>
              <option value="stock-low">Stock low to high</option><option value="stock-high">Stock high to low</option>
            </Select>
          </div>
          <ActionButton variant="subtle" disabled={!hasFilters} onClick={clearFilters}>Clear filters</ActionButton>
          <TaxonomyPicker intent="filter" disabled={!taxonomy.data} nodes={taxonomy.nodes} value={classification}
            onChange={value => { setClassification(value); setPage(0); }} />
          {taxonomy.error && <div className="catalogue-category-error">
            <LoadState error="Could not load catalogue classifications." retry={taxonomy.reload} />
          </div>}
        </div>
        {source.data && source.error && <LoadState error={source.error} retry={source.reload} stale />}
        <table className="tilework-data-grid catalogue-table" role="table" aria-label="Products">
          <thead role="rowgroup"><tr role="row">
            {(Object.keys(directions) as (keyof typeof directions)[]).map((column) => {
              const [asc, desc] = directions[column];
              const direction = sort === asc ? 'ascending' : sort === desc ? 'descending' : undefined;
              const Icon = direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowDownUp;
              return <th key={column} scope="col" role="columnheader" aria-sort={direction}>
                <ActionButton variant="subtle" className="catalogue-sort-button"
                  onClick={() => changeSort(sort === asc ? desc : asc)}>
                  {column}<Icon size={13} aria-hidden="true" />
                </ActionButton>
              </th>;
            })}
            <th scope="col" role="columnheader">Publication</th>
            {hasActions && <th className="catalogue-action-heading" scope="col" role="columnheader">Actions</th>}
          </tr></thead>
          <tbody role="rowgroup" aria-busy={loading || undefined}>
            {rows.map((item) => <CatalogueRow key={item.sku} classification={taxonomyById.get(item.taxonomyId ?? item.department)}
              {...{ item, canEdit, canReceive, open, list }} />)}
            {!rows.length && <tr role="row" className="catalogue-state"><td role="cell" colSpan={hasActions ? 5 : 4}>
              {!source.data ? <LoadState error={source.error} retry={source.reload} /> : hasFilters
                ? <div><p>No products match these filters.</p><ActionButton variant="subtle" onClick={clearFilters}>
                    Clear catalogue filters
                  </ActionButton></div>
                : <div><p>Your catalogue is empty.</p>{canEdit && <ActionLink href={add}>Create your first product</ActionLink>}</div>}
            </td></tr>}
          </tbody>
        </table>
        <footer className="catalogue-pagination">
          <span role="status">{source.data && (rows.length
            ? `Showing ${quantity.format(page * pageSize + 1)}–${quantity.format(page * pageSize + rows.length)} of ${quantity.format(total)} products`
            : '0 products')}</span>
          <nav className="catalogue-page-controls" aria-label="Catalogue pages">
            <Select label="Rows per page" aria-label="Rows per page" value={pageSize} onChange={event => {
              setPageSize(Number(event.target.value)); setPage(0);
            }}>
              {pageSizes.map(size => <option key={size} value={size}>{size}</option>)}
            </Select>
            <ActionButton variant="default" aria-label="Previous page" aria-disabled={!source.data || page === 0}
              onClick={() => { if (source.data && page > 0) setPage(page - 1); }}>
              <ChevronLeft size={17} aria-hidden="true" />
            </ActionButton>
            <span>{source.data ? `Page ${page + 1} of ${lastPage + 1}` : 'Page ' + (page + 1)}</span>
            <ActionButton variant="default" aria-label="Next page" aria-disabled={!source.data || page >= lastPage}
              onClick={() => { if (source.data && page < lastPage) setPage(page + 1); }}>
              <ChevronRight size={17} aria-hidden="true" />
            </ActionButton>
          </nav>
        </footer>
      </section>
      {modal && (
        <Editor
          title={
            {
              import: 'Import catalogue drafts',
              review: 'Review listing',
              receipt: 'Receive stock',
              assets: 'Product files',
            }[modal.kind]
          }
          description={'item' in modal ? modal.item.name : undefined}
          close={() => setModal(null)}
        >
          {modal.kind === 'import' && <Importer done={done} />}
          {modal.kind === 'review' && <Review item={modal.item} done={done} />}
          {modal.kind === 'receipt' && <Receipt sku={modal.item.sku} done={done} />}
          {modal.kind === 'assets' && <Assets item={modal.item} refresh={source.reload} />}
        </Editor>
      )}
      {review && canEdit && <Editor title="Review listing" description={judgement.data?.name} close={() => setReview('')}>
        {judgement.data ? <Review item={judgement.data} done={done} /> : <LoadState error={judgement.error} retry={judgement.reload} />}
      </Editor>}
    </>
  );
}
