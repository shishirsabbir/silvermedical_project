import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  ArrowRight, Boxes, ClipboardCheck, CreditCard, Layers3, MailWarning, RefreshCw,
  Search, Truck, Undo2,
} from 'lucide-react';
import { Button, Dialog, Input } from 'tilework-ui';
import { api, useResource } from './api';
import type { Staff } from './team';
import './workspace-overview.css';

type RecordLink = { id: string; label: string; detail: string; href: string };
type RecordGroup = { id: string; label: string; items: RecordLink[] };
type Queue = RecordGroup & { count: number; href: string };
type Overview = { queues: Queue[] };

const queueIcons = {
  catalogue: Layers3,
  dispatch: Truck,
  stock: Boxes,
  professionals: ClipboardCheck,
  refunds: Undo2,
  payments: CreditCard,
  mail: MailWarning,
};
const defaultIcon = Layers3;
const countFormat = new Intl.NumberFormat('en-GB');

function RecordLinks({ items, onFollow }: { items: RecordLink[]; onFollow?: () => void }) {
  return <ul className="workspace-records">
    {items.map(item => <li key={item.id}>
      <a href={item.href} onClick={onFollow}>
        <span><strong>{item.label}</strong><small>{item.detail}</small></span>
        <ArrowRight size={15} aria-hidden="true" />
      </a>
    </li>)}
  </ul>;
}

export function WorkspaceOverview({ user }: { user: Staff }) {
  const [data, setData] = useState<Overview>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const setupKey = 'sm-onboarding-dismissed:' + user.id;
  const [showSetup, setShowSetup] = useState(() => {
    try { return user.isSuperAdmin && localStorage.getItem(setupKey) !== '1'; }
    catch { return user.isSuperAdmin; }
  });
  useEffect(() => {
    const controller = new AbortController();
    api<Overview>('/admin/workspace/overview', { signal: controller.signal }).then(
      result => {
        if (controller.signal.aborted) return;
        setData(result);
        setError(false);
        setLoading(false);
      },
      () => {
        if (controller.signal.aborted) return;
        setError(true);
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [revision]);

  function refresh() {
    setLoading(true);
    setError(false);
    setRevision(value => value + 1);
  }

  function dismissSetup() {
    try { localStorage.setItem(setupKey, '1'); }
    catch { /* Dismiss for this visit if browser storage is unavailable. */ }
    setShowSetup(false);
  }

  return <div className="workspace-overview">
    {showSetup && <section className="workspace-setup panel" aria-labelledby="workspace-setup-title">
      <div className="workspace-overview-heading">
        <h2 id="workspace-setup-title">Set up your workspace</h2>
        <Button variant="subtle" onClick={dismissSetup}>Dismiss</Button>
      </div>
      <div className="workspace-setup-links">
        <a href="#settings/delivery">Review delivery settings <ArrowRight size={15} aria-hidden="true" /></a>
        <a href="#taxonomy">Organise the catalogue <ArrowRight size={15} aria-hidden="true" /></a>
        <a href="#team">Invite staff <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
    </section>}
    <section aria-labelledby="workspace-attention-title" aria-busy={loading}>
      <div className="workspace-overview-heading workspace-attention-heading">
        <h2 id="workspace-attention-title">Needs attention</h2>
        <Button variant="default" onClick={refresh} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" />{loading ? 'Refreshing' : 'Refresh queues'}
        </Button>
      </div>
      {error && <div className="workspace-overview-state" role="alert">
        <p>{data ? 'Queues could not refresh. Showing the last loaded records.' : 'Work queues could not load.'}</p>
        <Button variant="default" onClick={refresh}>Retry</Button>
      </div>}
      {!data && loading && <div className="workspace-overview-state" role="status">Loading your work queues…</div>}
      {data?.queues.length === 0 && <div className="workspace-overview-state">No work queues are assigned to your role.</div>}
      {data && <div className="workspace-queues">
        {data.queues.map(queue => {
          const Icon = queueIcons[queue.id as keyof typeof queueIcons] ?? defaultIcon;
          return <section key={queue.id} className="panel workspace-queue" aria-labelledby={'workspace-queue-' + queue.id}>
            <header>
              <span className="workspace-queue-icon" data-active={queue.count > 0}><Icon size={18} aria-hidden="true" /></span>
              <h3 id={'workspace-queue-' + queue.id}>{queue.label}</h3>
              <a href={queue.href} className="workspace-queue-count" aria-label={countFormat.format(queue.count) + ' · Open ' + queue.label}>
                <strong>{countFormat.format(queue.count)}</strong><ArrowRight size={15} aria-hidden="true" />
              </a>
            </header>
            {queue.items.length ? <RecordLinks items={queue.items} /> :
              <p className="workspace-queue-empty">Nothing needs attention.</p>}
          </section>;
        })}
      </div>}
    </section>
  </div>;
}

function SearchResults({ close, inputRef }: { close: () => void; inputRef: RefObject<HTMLInputElement | null> }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [query]);
  const resource = useResource<{ groups: RecordGroup[] }>(
    search.length >= 2 ? '/admin/workspace/search?' + new URLSearchParams({ q: search }) : '',
  );
  const groups = resource.data?.groups.filter(group => group.items.length) ?? [];
  const ready = query.trim() === search;

  return <div className="workspace-search-results">
    <Input ref={inputRef} type="search" label="Search records" value={query} maxLength={120}
      placeholder="Product, SKU, order reference or lot" onChange={event => setQuery(event.target.value)} />
    {query.trim().length < 2 ? <p className="workspace-search-hint">Enter two or more characters to search.</p> :
      ready && resource.error ? <div className="workspace-overview-state" role="alert">
        <p>Search could not load.</p><Button variant="default" onClick={resource.reload}>Retry</Button>
      </div> : !ready || !resource.data ? <p className="workspace-search-hint" role="status">Searching…</p> :
        groups.length === 0 ? <p className="workspace-search-hint" role="status">No matching records. Check the reference or try a shorter search.</p> :
          <div aria-live="polite">{groups.map(group => <section key={group.id} className="workspace-search-group">
            <h3>{group.label}</h3><RecordLinks items={group.items} onFollow={close} />
          </section>)}</div>}
  </div>;
}

export function WorkspaceSearch() {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  return <>
    <Button className="workspace-search-trigger" variant="subtle" onClick={() => setOpen(true)} aria-label="Search WorkSpace" aria-haspopup="dialog">
      <Search size={18} aria-hidden="true" /><span>Search WorkSpace</span>
    </Button>
    <Dialog title="Search WorkSpace" open={open} onOpenChange={setOpen}
      initialFocusRef={inputRef} className="workspace-search-dialog"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          setOpen(false);
        }
      }}>
      {open && <SearchResults close={() => setOpen(false)} inputRef={inputRef} />}
    </Dialog>
  </>;
}
