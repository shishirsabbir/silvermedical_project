import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Cloud, Database, Download, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button, Input, Select } from 'tilework-ui';
import { money, prefix, save, useResource } from './api';
import { GridTable, LoadState, Panel, Tag, TaskForm } from './kit';

const areaLabels: Record<string, string> = {
  catalogue: 'Catalogue', stock: 'Stock', orders: 'Orders & finance', delivery: 'Delivery',
  countries: 'Country Data', markets: 'Markets',
  professional: 'Professional review', staff: 'Staff access', bugs: 'Bug reports', settings: 'Settings', system: 'System',
};
const filters = ['q','actor','area','action','from','to'] as const;
const actionLabels: Record<string, string> = {
  'order.refund': 'Refund confirmed', 'refund.failed': 'Refund failed', 'refund.requested': 'Refund requested',
  'staff.setup_completed': 'WorkSpace set up', 'mail.retry': 'Email queued for retry',
  'delivery.policy_reviewed': 'Delivery rate reviewed', 'stock.receive': 'Stock received',
  'delivery.profile_created': 'Delivery profile created', 'delivery.profile_updated': 'Delivery profile updated',
  'staff.invite': 'Staff invited', 'staff.deactivate': 'Staff deactivated', 'order.dispatch': 'Order dispatched',
};
function label(key: string) { return key.replace(/^[^.]+\./, '').replace(/[-_]+/g, ' ').replace(/^./, char => char.toUpperCase()); }
function timestamp(value: string) { return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); }
type RateChange = { enabled: boolean; feePence: number | null; freeThresholdPence: number | null; vatBps: number | null };
function rateSummary(rate: RateChange) {
  return [rate.enabled ? 'Enabled' : 'Disabled', rate.feePence === null ? 'Fee unset' : money(rate.feePence),
    rate.freeThresholdPence === null ? 'No free threshold' : 'Free from ' + money(rate.freeThresholdPence),
    rate.vatBps === null ? 'VAT unset' : (rate.vatBps / 100) + '% VAT'].join(' · ');
}
interface ActivityEvent {
  id: string; actor: string; action: string; area: string; target: string; record: string; href?: string;
  reason: string; createdAt: string; previous: RateChange | null; current: RateChange | null;
}
export function WorkspaceActivity({ route, canExport }: { route: string; canExport: boolean }) {
  const params = new URLSearchParams(route.split('?')[1]);
  const query = params.toString();
  const result = useResource<{ events: ActivityEvent[]; page: number; hasNext: boolean }>('/admin/audit?' + query, true);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const key of filters) {
      const value = String(values.get(key) ?? '').trim();
      if (value) next.set(key, value);
    }
    location.hash = 'activity' + (next.size ? '?' + next : '');
  }
  function page(value: number) {
    const next = new URLSearchParams(params);
    if (value === 1) next.delete('page');
    else next.set('page', String(value));
    location.hash = 'activity?' + next;
  }
  async function download() {
    setExporting(true);
    setExportError('');
    try {
      const response = await fetch(prefix + '/admin/audit/export?' + query, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'The activity report could not be exported.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'workspace-activity.csv';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setExportError((cause as Error).message); }
    finally { setExporting(false); }
  }
  return <Panel title="Workspace events" tools={<div className="button-row">
    <Button variant="default" onClick={result.reload}><RefreshCw size={15} /> Refresh</Button>
    {canExport && <Button variant="default" disabled={exporting} onClick={() => void download()}><Download size={15} /> {exporting ? 'Preparing…' : 'Export CSV'}</Button>}
  </div>}>
    <form className="workspace-activity-filters" onSubmit={apply} key={query}>
      <Input label="Search records" name="q" type="search" placeholder="Record, reference or reason" maxLength={160} defaultValue={params.get('q') ?? ''} />
      <Select label="Area" name="area" defaultValue={params.get('area') ?? ''}>
        <option value="">All areas</option>{Object.entries(areaLabels).map(([key,value]) => <option key={key} value={key}>{value}</option>)}
      </Select>
      <Input label="Actor" name="actor" maxLength={100} defaultValue={params.get('actor') ?? ''} />
      <Input label="Action" name="action" maxLength={100} placeholder="e.g. refund" defaultValue={params.get('action') ?? ''} />
      <Input label="From (UTC)" name="from" type="date" defaultValue={params.get('from') ?? ''} />
      <Input label="To (UTC)" name="to" type="date" defaultValue={params.get('to') ?? ''} />
      <div className="button-row"><Button type="submit" variant="primary">Apply filters</Button>
        {query && <a className="tilework-button" data-variant="subtle" href="#activity">Clear</a>}</div>
    </form>
    {exportError && <p role="alert" className="live-error">{exportError}</p>}
    {result.error && <LoadState error={result.error} retry={result.reload} stale={Boolean(result.data)} />}
    {result.data ? <>
      <GridTable headings={['Time','Actor','Action','Record']} empty={result.data.events.length ? undefined : 'No activity matches these filters.'}>
        {result.data.events.map(event => <tr key={event.id}>
          <td><time dateTime={event.createdAt}>{timestamp(event.createdAt)}</time></td>
          <td>{event.actor}</td>
          <td><strong>{actionLabels[event.action] ?? label(event.action)}</strong><small>{areaLabels[event.area] ?? event.area}</small></td>
          <td>{event.href ? <a href={event.href} className="text-link">{event.record || 'Open record'} <ArrowUpRight size={13} /></a> : event.record}
            {event.reason && <small>{event.reason}</small>}
            {event.previous && event.current && <details className="activity-change"><summary>View change</summary>
              <p><strong>Before</strong> {rateSummary(event.previous)}</p><p><strong>After</strong> {rateSummary(event.current)}</p></details>}
          </td>
        </tr>)}
      </GridTable>
      <div className="pager"><span>Page {result.data.page}</span>
        <Button variant="default" disabled={result.data.page <= 1} onClick={() => page(result.data!.page - 1)}>Previous</Button>
        <Button variant="default" disabled={!result.data.hasNext} onClick={() => page(result.data!.page + 1)}>Next</Button>
      </div>
    </> : !result.error && <LoadState retry={result.reload} />}
  </Panel>;
}

interface StatusReport {
  database: string; schemaVersion: number; paymentMethods: string[]; sandboxPayments: boolean; openProviderOrders: number;
  latestPayment?: { provider: string; kind: string; created_at: string } | null;
  latestPaymentException?: { action: string; created_at: string } | null;
  worker: { mode: string; seenAt: string; lastSentAt: string; lastFailedAt: string; active: boolean } | null;
  mail: { state: string; count: number }[];
  failedMail: { id: string; subject: string; created_at: string }[];
  backup: { status: 'verified' | 'failed'; checkedAt: string; engine: string; lastVerifiedAt: string | null } | null;
  storage: 'readable' | 'failed' | 'unverified';
}
export function WorkspaceSystem({ route }: { route: string }) {
  const [path, raw] = route.split('?');
  const mailOnly = path === '#system/mail';
  const messageId = new URLSearchParams(raw).get('message');
  const result = useResource<StatusReport>('/admin/operations', true);
  const data = result.data;
  const messages = data?.failedMail.filter(item => !messageId || item.id === messageId) ?? [];
  return <div className="live-stack">
    <nav aria-label="System views" className="workspace-view-tabs">
      <a href="#system" aria-current={!mailOnly ? 'page' : undefined}>Service health</a>
      <a href="#system/mail" aria-current={mailOnly ? 'page' : undefined}>Email queue</a>
    </nav>
    {result.error && <LoadState error={result.error} retry={result.reload} stale={Boolean(data)} />}
    {!data && !result.error && <LoadState retry={result.reload} />}
    {data && !mailOnly && <Panel title="Service health" tools={<Button variant="default" onClick={result.reload}><RefreshCw size={15} /> Refresh</Button>}>
      <div className="workspace-service-grid">
        <article><Database size={20} /><h3>Database</h3><strong>Reachable</strong><p>{data.database} · Schema {data.schemaVersion}</p></article>
        <article><Cloud size={20} /><h3>Media storage</h3><strong>{{readable:'Sample object readable', failed:'Sample read failed', unverified:'Awaiting first sample check'}[data.storage]}</strong></article>
        <article><Mail size={20} /><h3>Email worker</h3><strong>{data.worker ? data.worker.active ? 'Recently active' : 'Heartbeat overdue' : 'No heartbeat recorded'}</strong>
          {data.worker && <p>{data.worker.mode} · {timestamp(data.worker.seenAt)}</p>}
          <a href="#system/mail" className="text-link">Open email queue</a></article>
        <article><ShieldCheck size={20} /><h3>Database backup</h3><strong>{data.backup ? data.backup.status === 'verified' ? 'Restore verified' : 'Verification failed' : 'Awaiting verification report'}</strong>
          {data.backup && <p>{data.backup.engine} · {timestamp(data.backup.checkedAt)}</p>}
          {data.backup?.status === 'failed' && data.backup.lastVerifiedAt && <p>Last verified {timestamp(data.backup.lastVerifiedAt)}</p>}</article>
        <article><ArrowUpRight size={20} /><h3>Payments</h3><strong>{data.paymentMethods.length ? data.paymentMethods.join(', ') : 'No methods configured'}</strong>
          {data.sandboxPayments && <p>Sandbox enabled</p>}
          {data.latestPayment && <p>Last {data.latestPayment.kind} · {data.latestPayment.provider} · {timestamp(data.latestPayment.created_at)}</p>}
          {data.latestPaymentException && <p>{data.latestPaymentException.action === 'refund.failed' ? 'Last failed refund' : 'Last held capture'} · {timestamp(data.latestPaymentException.created_at)}</p>}
          <a className="text-link" href="#finance/payments">{data.openProviderOrders} open handoffs</a></article>
      </div>
    </Panel>}
    {data && mailOnly && <Panel title="Service email queue" tools={<Button variant="default" onClick={result.reload}><RefreshCw size={15} /> Refresh</Button>}>
      <p className="live-help">{data.mail.length ? data.mail.map(item => item.count + ' ' + item.state).join(' · ') : 'The email queue is empty.'}</p>
      {data.worker?.lastSentAt && <p className="live-help">Last delivery {timestamp(data.worker.lastSentAt)}</p>}
      {data.worker?.lastFailedAt && <p className="live-help">Last failure {timestamp(data.worker.lastFailedAt)}</p>}
      {messageId && <a href="#system/mail" className="text-link">Show all failed messages</a>}
      <GridTable headings={['Failed message','Queued','Status','Action']} empty={messages.length ? undefined : messageId ? 'This message is no longer in the failed queue.' : 'No failed messages.'}>
        {messages.map(message => <tr key={message.id}>
          <td><strong>{message.subject}</strong></td><td>{timestamp(message.created_at)}</td><td><Tag value="failed" /></td>
          <td><TaskForm submit="Retry delivery" action={async () => {
            await save('/admin/operations/retry-mail', { id: message.id }); result.reload();
          }} /></td>
        </tr>)}
      </GridTable>
    </Panel>}
  </div>;
}
