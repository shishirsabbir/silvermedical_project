import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Bug, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Badge, Button, Dialog, InfoBar, Textarea } from 'tilework-ui';
import { api, formText, prefix, save, useResource } from './api';
import { Field, GridTable, LoadState, Panel, SelectField, TaskForm } from './kit';
import './staff-collaboration.css';

const bugPath = '/admin/bug-reports';
const noticePath = '/admin/notifications';
const bugHref = '#bug-reports';
const reporterEvent = 'staff-open-bug-reporter';
const noticeEvent = 'staff-notifications-changed';
const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const stateLabels = { open: 'Open', 'in-progress': 'In progress', 'ready-to-verify': 'Ready to verify', resolved: 'Resolved' };
const severityLabels = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };
const activityLabels = { comment: 'Comment', assign: 'Assignment', start: 'Work started', fix: 'Fix submitted', verify: 'Verified and resolved' };

type Status = keyof typeof stateLabels;
type Severity = keyof typeof severityLabels;
type ReporterContext = { page?: string; requestReference?: string };
type Notice = { id: string; kind: 'bug' | 'refund' | 'dispatch' | 'professional'; title: string; href: string; createdAt: string; readAt: string | null };
type NoticeList = { items: Notice[]; page: number; more: boolean; unread: number; asOf: string };
type NoticePreferences = { bugReports: boolean; finance: boolean; workQueues: boolean; canReceiveFinance: boolean; canReceiveWork: boolean };
type BugSummary = { id: string; title: string; reportReference: string; severity: Severity; status: Status; reporter: string; assignee: string | null; createdAt: string; updatedAt: string };
type BugQueue = { items: BugSummary[]; total: number; page: number; limit: number; canTriage: boolean };
type BugDetail = BugSummary & {
  revision: number; steps: string; expected: string; actual: string; page: string; requestReference: string;
  assigneeId: string | null; fixer: string | null; verifier: string | null; hasScreenshot: boolean;
  assignableStaff: { id: string; name: string }[];
  capabilities: { canAssign: boolean; canStart: boolean; canSubmitFix: boolean; canVerify: boolean };
  discussion: { id: string; kind: keyof typeof activityLabels; message: string; createdAt: string; author: string }[];
};

function Time({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormat.format(new Date(value))}</time>;
}

function noticeChanged() {
  window.dispatchEvent(new Event(noticeEvent));
}

function useUnreadNotices(staffId: string) {
  const [summary, setSummary] = useState<{ staffId: string; count?: number; stale?: boolean }>();
  useEffect(() => {
    let controller: AbortController | undefined;
    function refresh() {
      if (document.visibilityState === 'hidden') return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      api<{ unread: number }>(noticePath + '/summary', { signal: request.signal }).then(({ unread }) => {
        if (!request.signal.aborted) setSummary({ staffId, count: unread });
      }).catch(() => {
        if (!request.signal.aborted) setSummary((current) => ({ staffId, stale: true, count: current?.staffId === staffId ? current.count : undefined }));
      });
    }
    refresh();
    const interval = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener(noticeEvent, refresh);
    return () => {
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener(noticeEvent, refresh);
    };
  }, [staffId]);
  return summary?.staffId === staffId ? summary : undefined;
}

export function StaffNotificationBell({ staffId }: { staffId: string }) {
  const summary = useUnreadNotices(staffId);
  const [open, setOpen] = useState(false);
  const count = summary?.count;
  const label = count === undefined ? 'Notifications' : `Notifications, ${count} unread`;
  const title = summary?.stale ? label + '. Could not refresh.' : label;
  return <>
    <Button variant="subtle" className="staff-notice-trigger" type="button" title={title} aria-label={title}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <Bell size={19} aria-hidden="true" />
      {count !== undefined && count > 0 && <span className="staff-notice-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </Button>
    {open && <NotificationInbox key={staffId} close={() => setOpen(false)} />}
  </>;
}

function NotificationInbox({ close }: { close: () => void }) {
  const [view, setView] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data, error: readError, reload } = useResource<NoticeList>(`${noticePath}?view=${view}&page=${page}`);
  function changeView(next: 'all' | 'unread') {
    setPage(1);
    setError('');
    setView(next);
  }
  async function update(path: string, data: unknown, method?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await save(path, data, method);
      if (view === 'unread') setPage(1);
      reload();
      noticeChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update this notification.');
    } finally {
      setBusy(false);
    }
  }
  return <Dialog className="staff-notice-dialog workspace-editor" title="Notifications" open onOpenChange={(next) => { if (!next) close(); }}>
    <div className="staff-inbox-toolbar">
      <div className="staff-notice-views" role="group" aria-label="Notification view">
        <Button variant={view === 'all' ? 'primary' : 'subtle'} aria-pressed={view === 'all'} onClick={() => changeView('all')}>All</Button>
        <Button variant={view === 'unread' ? 'primary' : 'subtle'} aria-pressed={view === 'unread'} onClick={() => changeView('unread')}>Unread</Button>
      </div>
      <Button variant="subtle" aria-label="Refresh notifications" title="Refresh notifications" onClick={() => { reload(); noticeChanged(); }}>
        <RefreshCw size={16} aria-hidden="true" />
      </Button>
    </div>
    {error && <InfoBar severity="error">{error}</InfoBar>}
    {!data || readError ? <LoadState error={readError} retry={reload} /> : <>
      {data.items.length ? <ul className="staff-notice-list">
        {data.items.map((item) => <li key={item.id} data-unread={!item.readAt || undefined}>
          <div>
            <a href={item.href} onClick={close}>{item.title}</a>
            <span><Time value={item.createdAt} />{item.readAt ? '' : ' · Unread'}</span>
          </div>
          <Button variant="subtle" disabled={busy} aria-label={`${item.readAt ? 'Mark unread' : 'Mark read'}: ${item.title}`}
            onClick={() => void update(`${noticePath}/${encodeURIComponent(item.id)}/read`, { read: !item.readAt }, 'PATCH')}>
            {item.readAt ? 'Mark unread' : 'Mark read'}
          </Button>
        </li>)}
      </ul> : <p className="staff-notice-empty" role="status">{view === 'unread' ? 'No unread notifications.' : 'No notifications yet.'}</p>}
      {(data.page > 1 || data.more) && <Pager page={data.page} more={data.more} move={setPage} />}
    </>}
    <footer className="staff-inbox-footer">
      <a className="text-link" href="#settings/notifications" onClick={close}>Notification preferences</a>
      {data && <Button variant="subtle" disabled={busy || !data.unread}
        onClick={() => void update(noticePath + '/read-all', { before: data.asOf })}>Mark all read</Button>}
    </footer>
  </Dialog>;
}

export function StaffNotificationPreferences() {
  const { data, error, reload } = useResource<NoticePreferences>(noticePath + '/preferences');
  return <Panel title="Notification preferences">
    {!data || error ? <LoadState error={error} retry={reload} /> :
      <TaskForm submit="Save preferences" success="Notification preferences saved." action={async (form) => {
        await save(noticePath + '/preferences', {
          bugReports: form.has('bugReports'), ...(data.canReceiveFinance ? { finance: form.has('finance') } : {}),
          ...(data.canReceiveWork ? { workQueues: form.has('workQueues') } : {}),
        }, 'PUT');
        noticeChanged();
      }}>
        <div className="staff-notice-preferences">
          <label><input type="checkbox" name="bugReports" defaultChecked={data.bugReports} /> Bug report assignments and updates</label>
          {data.canReceiveFinance && <label><input type="checkbox" name="finance" defaultChecked={data.finance} /> Refunds awaiting completion</label>}
          {data.canReceiveWork && <label><input type="checkbox" name="workQueues" defaultChecked={data.workQueues} /> New work in your operational queues</label>}
        </div>
      </TaskForm>}
  </Panel>;
}

export function openStaffBugReporter(context: ReporterContext = {}) {
  window.dispatchEvent(new CustomEvent<ReporterContext>(reporterEvent, { detail: context }));
}

export function StaffBugReportShortcut({ page, requestReference, compact = false }: ReporterContext & { compact?: boolean }) {
  return <Button type="button" variant="subtle" className={compact ? 'staff-report-trigger' : ''} title="Report a bug" aria-label="Report a bug"
    aria-haspopup="dialog" onClick={() => openStaffBugReporter({ page, requestReference })}>
    <Bug size={17} aria-hidden="true" /> <span>Report a bug</span>
  </Button>;
}

export function StaffBugReporter({ staffId }: { staffId: string }) {
  const [opening, setOpening] = useState<(ReporterContext & { staffId: string }) | null>(null);
  useEffect(() => {
    function show(event: Event) {
      const context = (event as CustomEvent<ReporterContext>).detail;
      const page = (context?.page || location.hash || '#overview').split('?')[0];
      setOpening({ staffId, page: /^#[a-z0-9/_.%~-]+$/i.test(page) ? page : '', requestReference: context?.requestReference });
    }
    window.addEventListener(reporterEvent, show);
    return () => window.removeEventListener(reporterEvent, show);
  }, [staffId]);
  return <>
    <StaffBugReportShortcut compact />
    {opening?.staffId === staffId && <ReportBugDialog context={opening} close={() => setOpening(null)} />}
  </>;
}

function screenshotBase64(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024)
    throw Error('Select a PNG, JPEG or WebP screenshot up to 3 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(Error('Could not read the screenshot.'));
    reader.readAsDataURL(file);
  });
}

function ReportBugDialog({ context, close }: { context: ReporterContext; close: () => void }) {
  const [pending, setPending] = useState(false);
  return <Dialog title="Report a bug" className="workspace-editor staff-bug-dialog" open onOpenChange={(next) => { if (!next && !pending) close(); }}>
    <TaskForm submit="Submit bug report" action={async (form) => {
      setPending(true);
      try {
        const screenshot = form.get('screenshot');
        const result = await save<{ id: string }>(bugPath, {
          title: formText(form, 'title'), severity: formText(form, 'severity'), page: formText(form, 'page'),
          requestReference: formText(form, 'requestReference'), steps: formText(form, 'steps'),
          expected: formText(form, 'expected'), actual: formText(form, 'actual'),
          ...(screenshot instanceof File && screenshot.size ? { screenshot: await screenshotBase64(screenshot) } : {}),
        });
        close();
        location.hash = `${bugHref}/${encodeURIComponent(result.id)}`;
        noticeChanged();
      } finally {
        setPending(false);
      }
    }}>
      <Field label="Report title" name="title" maxLength={140} required />
      <SelectField label="Severity" name="severity" defaultValue="medium"><Options labels={severityLabels} /></SelectField>
      <div className="staff-bug-context">
        <Field label="WorkSpace page" name="page" defaultValue={context.page} maxLength={240} />
        <Field label="Request reference (optional)" name="requestReference" defaultValue={context.requestReference} maxLength={100} />
      </div>
      <Textarea label="Steps to reproduce" name="steps" rows={3} maxLength={3000} required />
      <Textarea label="Expected behaviour" name="expected" rows={2} maxLength={1600} required />
      <Textarea label="Actual behaviour" name="actual" rows={2} maxLength={1600} required />
      <Field label="Screenshot (optional)" type="file" name="screenshot" accept="image/png,image/jpeg,image/webp" />
      <p className="live-help">PNG, JPEG or WebP, up to 3 MB. Remove customer details and credentials before attaching.</p>
    </TaskForm>
  </Dialog>;
}

function Pager({ page, more, move }: { page: number; more: boolean; move: (page: number) => void }) {
  return <div className="staff-collab-pagination" aria-label="Pagination">
    <Button variant="subtle" aria-label="Previous page" disabled={page < 2} onClick={() => move(page - 1)}><ChevronLeft size={17} aria-hidden="true" /> Previous</Button>
    <span>Page {page}</span>
    <Button variant="subtle" aria-label="Next page" disabled={!more} onClick={() => move(page + 1)}>Next <ChevronRight size={17} aria-hidden="true" /></Button>
  </div>;
}

function Options({ labels }: { labels: Record<string, string> }) {
  return <>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>;
}

function ReportStatus({ status }: { status: Status }) {
  return <Badge className="staff-bug-status" data-status={status}>{stateLabels[status]}</Badge>;
}

function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge className="staff-bug-severity" data-severity={severity}>{severityLabels[severity]}</Badge>;
}

export function StaffBugReports({ route, staffId }: { route: string; staffId: string }) {
  const [search, setSearch] = useState({ q: '', status: '', severity: '', mine: false });
  const [page, setPage] = useState(1);
  const reportId = /^#bug-reports\/([a-z0-9-]{1,80})(?:\?|$)/i.exec(route)?.[1];
  if (reportId) return <ReportDetail key={`${staffId}:${reportId}`} reportId={reportId} />;
  return <BugQueueView key={staffId} search={search} page={page} setPage={setPage} setSearch={setSearch} />;
}

type BugFilters = { q: string; status: string; severity: string; mine: boolean };

function BugQueueView({ search, page, setPage, setSearch }: { search: BugFilters; page: number; setPage: (page: number) => void; setSearch: (search: BugFilters) => void }) {
  const params = new URLSearchParams({ page: String(page) });
  if (search.q) params.set('q', search.q);
  if (search.status) params.set('status', search.status);
  if (search.severity) params.set('severity', search.severity);
  if (search.mine) params.set('mine', 'true');
  const { data, error, reload } = useResource<BugQueue>(bugPath + '?' + params);
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPage(1);
    setSearch({ q: formText(form, 'q'), status: formText(form, 'status'), severity: formText(form, 'severity'), mine: form.has('mine') });
  }
  return <Panel title="Reported issues" tools={<StaffBugReportShortcut />}>
    <form className="staff-bug-search" onSubmit={filter}>
      <Field label="Search reports" name="q" type="search" defaultValue={search.q} maxLength={120} placeholder="Title or reference" />
      <SelectField label="Status" name="status" defaultValue={search.status} required={false}><option value="">All statuses</option><Options labels={stateLabels} /></SelectField>
      <SelectField label="Severity" name="severity" defaultValue={search.severity} required={false}><option value="">All severities</option><Options labels={severityLabels} /></SelectField>
      <Button type="submit" variant="primary">Apply filters</Button>
      <label className="staff-bug-mine"><input type="checkbox" name="mine" defaultChecked={search.mine} /> My reports only</label>
    </form>
    {!data || error ? <LoadState error={error} retry={reload} /> : <>
      <p className="staff-bug-results" role="status">{data.total} {data.total === 1 ? 'report' : 'reports'}</p>
      <GridTable headings={['Report', 'Severity', 'Status', 'Owner', 'Updated']} empty={data.items.length ? undefined : 'No matching bug reports.'}>
        {data.items.map((report) => <tr key={report.id}>
          <td><a className="staff-bug-link" href={`${bugHref}/${encodeURIComponent(report.id)}`}>{report.title}</a><small>{report.reportReference} · Reported by {report.reporter}</small></td>
          <td><SeverityBadge severity={report.severity} /></td><td><ReportStatus status={report.status} /></td>
          <td>{report.assignee ?? 'Unassigned'}</td><td><Time value={report.updatedAt} /></td>
        </tr>)}
      </GridTable>
      {(data.page > 1 || data.page * data.limit < data.total) && <Pager page={data.page} more={data.page * data.limit < data.total} move={setPage} />}
    </>}
  </Panel>;
}

function ReportDetail({ reportId }: { reportId: string }) {
  const path = `${bugPath}/${encodeURIComponent(reportId)}`;
  const { data: report, error, reload } = useResource<BugDetail>(path);
  const [action, setAction] = useState<'start' | 'fix' | 'verify' | 'assign' | null>(null);
  const [commentRevision, setCommentRevision] = useState(0);
  if (!report || error) return <Panel title="Bug report"><a className="text-link" href={bugHref}>Back to bug reports</a><LoadState error={error} retry={reload} /></Panel>;
  const capabilities = report.capabilities;
  const actionLabel = { start: 'Start work', fix: 'Submit fix for verification', verify: 'Verify and resolve', assign: 'Assign owner' };
  return <div className="live-stack staff-bug-detail">
    <a className="text-link staff-bug-back" href={bugHref}><ChevronLeft size={16} aria-hidden="true" /> Back to bug reports</a>
    <Panel title={report.title} tools={<div className="staff-bug-badges"><ReportStatus status={report.status} /><SeverityBadge severity={report.severity} /></div>}>
      <dl className="record-details staff-bug-metadata">
        <div><dt>Report reference</dt><dd>{report.reportReference}</dd></div>
        <div><dt>Reported by</dt><dd>{report.reporter}</dd></div>
        <div><dt>Owner</dt><dd>{report.assignee ?? 'Unassigned'}</dd></div>
        <div><dt>Created</dt><dd><Time value={report.createdAt} /></dd></div>
        {report.page && <div><dt>Page</dt><dd><a className="text-link" href={report.page}>{report.page.slice(1)}</a></dd></div>}
        {report.requestReference && <div><dt>Request reference</dt><dd><code>{report.requestReference}</code></dd></div>}
        {report.fixer && <div><dt>Fix submitted by</dt><dd>{report.fixer}</dd></div>}
        {report.verifier && <div><dt>Verified by</dt><dd>{report.verifier}</dd></div>}
      </dl>
      <div className="staff-bug-actions">
        {capabilities.canAssign && <Button variant="subtle" onClick={() => setAction('assign')}>{actionLabel.assign}</Button>}
        {capabilities.canStart && <Button variant="primary" onClick={() => setAction('start')}>{actionLabel.start}</Button>}
        {capabilities.canSubmitFix && <Button variant="primary" onClick={() => setAction('fix')}>{actionLabel.fix}</Button>}
        {capabilities.canVerify && <Button variant="primary" onClick={() => setAction('verify')}>{actionLabel.verify}</Button>}
        {report.status === 'ready-to-verify' && !capabilities.canVerify && <p className="live-help">Awaiting verification by another staff member.</p>}
      </div>
    </Panel>
    <Panel title="Reproduction">
      <div className="staff-bug-description">
        <section><h3>Steps to reproduce</h3><p>{report.steps}</p></section>
        <section><h3>Expected behaviour</h3><p>{report.expected}</p></section>
        <section><h3>Actual behaviour</h3><p>{report.actual}</p></section>
        {report.hasScreenshot && <details className="staff-bug-screenshot"><summary>View screenshot</summary><img src={`${prefix}${path}/screenshot`} alt="Screenshot submitted with this report" loading="lazy" /></details>}
      </div>
    </Panel>
    <Panel title="Discussion">
      {report.discussion.length ? <ol className="staff-bug-discussion">
        {report.discussion.map((entry) => <li key={entry.id}>
          <header><strong>{entry.author}</strong><span>{activityLabels[entry.kind]} · <Time value={entry.createdAt} /></span></header>
          <p>{entry.message}</p>
        </li>)}
      </ol> : <p className="staff-notice-empty">No comments yet.</p>}
      <div className="staff-bug-comment"><TaskForm key={commentRevision} submit="Post comment" action={async (form) => {
        await save(path + '/comments', { message: formText(form, 'message') });
        setCommentRevision((value) => value + 1);
        reload();
      }}><Textarea name="message" label="Comment" required rows={3} maxLength={2000} /></TaskForm></div>
    </Panel>
    {action && <Dialog title={actionLabel[action]} className="workspace-editor" open onOpenChange={(open) => { if (!open) setAction(null); }}>
      <TaskForm submit={actionLabel[action]} action={async (form) => {
        try {
          await save(path, { action, revision: report.revision, assignee: formText(form, 'assignee'), note: formText(form, 'note') }, 'PATCH');
          setAction(null);
          noticeChanged();
        } finally {
          reload();
        }
      }}>
        {action === 'assign' && <SelectField label="Report owner" name="assignee" defaultValue={report.assigneeId ?? ''}>
          <option value="">Select staff member</option>{report.assignableStaff.map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}
        </SelectField>}
        {action === 'start' && <p>Move this report to In progress.</p>}
        {(action === 'fix' || action === 'verify') && <Textarea label={action === 'fix' ? 'Fix note' : 'Verification note'} name="note" rows={4} maxLength={2000} required />}
      </TaskForm>
    </Dialog>}
  </div>;
}
