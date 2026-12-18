import { Checkbox } from 'tilework-ui';
import { useEffect, useState } from 'react';
import { save } from './api';
import { Field, GridTable, Panel, SelectField, TaskForm } from './kit';

function settlementRows(input: string, complete: boolean) {
  if (input.length > 2_000_000) throw Error('Choose a CSV file smaller than 2 MB.');
  const csv = input.replace(/^\uFEFF/, '').trimEnd();
  const token = /("(?:[^"]|"")*"|[^"\r\n,]*)(,|\r\n|[\r\n]|$)/gy;
  const rows: string[][] = [];
  let row: string[] = [];
  while (token.lastIndex < csv.length) {
    const match = token.exec(csv);
    if (!match) throw Error('Invalid CSV quoting.');
    row.push(match[1].startsWith('"') ? match[1].slice(1, -1).replaceAll('""', '"') : match[1].trim());
    if (match[2] !== ',') {
      if (row.some(Boolean)) rows.push(row);
      row = [];
    }
  }
  if (row.length) rows.push([...row, '']);
  const header = rows.shift() || [];
  const column = (canonical: string, alias = canonical) => {
    const i = header.indexOf(canonical);
    return i === -1 ? header.indexOf(alias) : i;
  };
  const ref = column('externalRef', 'external_ref'),
    amount = column('amountPence', 'amount'),
    kind = column('kind'),
    currencyColumn = column('currency');
  if (
    ref < 0 ||
    amount < 0 ||
    kind < 0 ||
    new Set(header).size !== header.length ||
    (!complete && !rows.length)
  ) {
    throw Error('Include a header and settlement rows with externalRef, amountPence and kind.');
  }
  return rows.map((cells, i) => {
    const externalRef = cells[ref]?.trim();
    const amountText = cells[amount]?.trim();
    const amountPence = Number(amountText);
    const event = cells[kind]?.trim();
    const currency = currencyColumn < 0 ? 'GBP' : cells[currencyColumn]?.trim().toUpperCase();
    if (
      cells.length !== header.length ||
      !externalRef ||
      !/^\d+$/.test(amountText) ||
      !Number.isSafeInteger(amountPence) ||
      amountPence <= 0 ||
      !/^[A-Z]{3}$/.test(currency) ||
      !['capture', 'refund'].includes(event)
    ) {
      throw Error(
        'Check the provider reference, amount in minor units, currency and event type on row ' + (i + 2) + '.',
      );
    }
    return { externalRef, amountPence, kind: event, currency };
  });
}
interface Comparison {
  matched: number;
  exceptions: { externalRef: string; detail: string }[];
}
export function Reconciliation() {
  const [result, setResult] = useState<Comparison | null>(null);
  const [complete, setComplete] = useState(false);
  const [download, setDownload] = useState('');
  useEffect(() => {
    if (!result?.exceptions.length) {
      setDownload('');
      return;
    }
    function cell(value: string) {
      const guarded = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
      return '"' + guarded.replaceAll('"', '""') + '"';
    }
    const rows = [['externalRef', 'detail'], ...result.exceptions.map((e) => [e.externalRef, e.detail])];
    const file = new Blob([rows.map((r) => r.map(cell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(file);
    setDownload(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);
  return (
    <Panel title="Compare settlement file">
      <TaskForm
        submit="Compare with ledger"
        action={async (form) => {
          setResult(null);
          const file = form.get('settlement');
          if (!(file instanceof File) || !file.size || file.size > 2_000_000)
            throw Error('Choose a CSV file up to 2 MB.');
          const rows = settlementRows(await file.text(), complete);
          const scope = complete
            ? { provider: form.get('provider'), from: String(form.get('from')), to: String(form.get('to')) }
            : undefined;
          if (scope && scope.from > scope.to)
            throw Error('The start date must be on or before the end date.');
          setResult(await save<Comparison>('/admin/finance/reconcile', { rows, scope }));
        }}
      >
        <Field label="Settlement CSV" type="file" accept=".csv,text/csv" name="settlement" required />
        <p className="live-help">
          Include externalRef, amountPence in minor units and kind (capture or refund). Include currency for non-GBP transactions.
        </p>
        <label className="check-field">
          <Checkbox checked={complete} onChange={(event) => setComplete(event.target.checked)} />{' '}
          Check for ledger entries missing from a complete provider statement
        </label>
        {complete && (
          <>
            <SelectField label="Statement provider" name="provider">
              <option value="paypal">PayPal</option>
              <option value="revolut">Revolut</option>
              <option value="local">Local test payment</option>
            </SelectField>
            <div className="field-grid">
              <Field label="From date (UTC)" type="date" name="from" required />
              <Field label="To date (UTC)" type="date" name="to" required />
            </div>
          </>
        )}
      </TaskForm>
      {result && (
        <div className="live-stack">
          <p role="status">
            {result.matched} matched · {result.exceptions.length}{' '}
            {result.exceptions.length === 1 ? 'exception' : 'exceptions'}
          </p>
          {result.exceptions.length > 0 && (
            <>
              <GridTable headings={['Provider reference', 'Exception']}>
                {result.exceptions.map((e, i) => (
                  <tr key={i}>
                    <td>{e.externalRef}</td>
                    <td>{e.detail}</td>
                  </tr>
                ))}
              </GridTable>
              {download && (
                <a className="text-link" href={download} download="settlement-exceptions.csv">
                  Download exceptions CSV
                </a>
              )}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
