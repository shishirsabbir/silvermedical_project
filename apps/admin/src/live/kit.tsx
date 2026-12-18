import { useRef, useState, type AnchorHTMLAttributes, type ReactNode, type FormEvent, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { Bug, Plus } from 'lucide-react';
import { Badge, Button, Dialog, InfoBar, Input, Select } from 'tilework-ui';
import { newProductHref } from './product-routes';
import { requestReference } from './api';

export function ActionLink({ className = '', ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...props} className={'tilework-button ' + className} data-variant="primary" />;
}

export function AddProductLink() {
  return <ActionLink href={newProductHref}><Plus size={17} aria-hidden="true" />Add product</ActionLink>;
}

export function SearchBox({ value, onChange, placeholder, label }: {
  value: string; onChange: (term: string) => void; placeholder: string; label: string;
}) {
  return <Input type="search" aria-label={label} placeholder={placeholder}
    value={value} onChange={(event) => onChange(event.target.value)} />;
}

export function Panel({ title, tools, children }: { title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <section className="live-panel panel">
      <header>
        <h2>{title}</h2>
        {tools}
      </header>
      {children}
    </section>
  );
}
export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <div className="live-field"><Input label={label} {...props} /></div>;
}
export function SelectField({ label, required = true, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <div className="live-field">
      <Select label={label} aria-label={label} required={required} {...props} />
    </div>
  );
}
export function Editor({
  title,
  description,
  close,
  children,
}: {
  title: string;
  description?: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      className="workspace-editor"
      title={title}
      description={description}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {children}
    </Dialog>
  );
}
export function TaskForm({
  action,
  submit,
  children,
  success,
  disabled,
}: {
  action: (form: FormData) => Promise<void>;
  submit: string;
  children?: ReactNode;
  success?: string;
  disabled?: boolean;
}) {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState({ error: '', message: '' });
  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const values = new FormData(event.currentTarget);
    lock.current = true;
    setPending(true);
    setResult({ error: '', message: '' });
    try {
      await action(values);
      setResult({ error: '', message: success ?? '' });
    } catch (error) {
      setResult({ error: error instanceof Error ? error.message : 'The operation failed.', message: '' });
    } finally {
      setPending(false);
      lock.current = false;
    }
  }
  return (
    <form className="task-form" onSubmit={run}>
      <fieldset disabled={pending}>{children}</fieldset>
      {result.error && (
        <InfoBar severity="error">{result.error}</InfoBar>
      )}
      {result.message && (
        <InfoBar severity="success">{result.message}</InfoBar>
      )}
      <Button variant="primary" type="submit" disabled={pending || disabled}>
        {pending ? 'Saving…' : submit}
      </Button>
    </form>
  );
}
export function LoadState({ error, retry, stale = false }: { error?: string; retry: () => void; stale?: boolean }) {
  const reportable = Boolean(error && document.querySelector('.staff-shell'));
  return error ? (
    <div className="live-error workspace-load-error">
      <div role="alert"><strong>{stale ? 'Showing the last loaded results.' : 'Could not load this section'}</strong><span>{error}</span></div>
      <div className="button-row">
        <Button variant="default" onClick={retry}>Retry</Button>
        {reportable && <Button variant="subtle" onClick={() => window.dispatchEvent(new CustomEvent('staff-open-bug-reporter', {
          detail: { page: location.hash, requestReference: requestReference(error) },
        }))}><Bug size={15} aria-hidden="true" /> Report a bug</Button>}
      </div>
    </div>
  ) : (
    <div role="status" className="live-help workspace-loading"><span>Loading records…</span><i aria-hidden="true" /></div>
  );
}
export function GridTable({
  headings,
  children,
  empty,
}: {
  headings: string[];
  children: ReactNode;
  empty?: string;
}) {
  return (
    <div className="table-scroll" role="region" aria-label={headings.join(', ')} tabIndex={0}>
      <table className="tilework-data-grid live-table">
        <thead>
          <tr>
            {headings.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children}
          {empty && (
            <tr>
              <td colSpan={headings.length}>{empty}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Tag({ value }: { value: string }) {
  const positive = ['approved', 'paid', 'dispatched', 'available'];
  const warning = ['held', 'return_requested', 'quarantined'];
  const accent = positive.includes(value) ? 'green' : warning.includes(value) ? 'amber' : undefined;
  return (
    <Badge className="live-tag" data-state={value} accent={accent}>
      {value.replaceAll('_', ' ')}
    </Badge>
  );
}
