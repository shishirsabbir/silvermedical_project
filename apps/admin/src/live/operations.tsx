import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Order, StaffOrder as StaffOrderRecord } from '@silver-medical/contracts';
import { majorUnits } from '@silver-medical/contracts/money';
import { Button as ActionButton } from 'tilework-ui';
import { formText, money, prefix, save, saveIntent, useResource } from './api';
import { Receipt } from './catalogue';
import { ActionLink, Editor, Field, GridTable, LoadState, Panel, SearchBox, SelectField, Tag, TaskForm } from './kit';
import { RefundStatusForm, type PendingRefund } from './team';
import { readProductPage } from './product-routes';

interface Lot {
  id: string;
  sku: string;
  lot: string;
  serial?: string;
  location: string;
  expiry?: string;
  quantity: number;
  reserved: number;
  quarantined: boolean;
}
interface Movement {
  id: string;
  sku: string;
  lotId: string;
  lot?: string;
  serial?: string;
  type: string;
  quantity: number;
  orderId?: string;
  reason: string;
  createdAt: string;
}
function availability(lot: Lot) {
  if (lot.quarantined) return 'quarantined';
  if (lot.expiry && lot.expiry < new Date().toISOString().slice(0, 10)) return 'expired';
  if (lot.quantity === 0) return 'depleted';
  return lot.quantity === lot.reserved ? 'reserved' : 'available';
}
export function Inventory({ role, route = '#stock' }: { role: string; route?: string }) {
  const initial = new URLSearchParams(route.split('?')[1]);
  const returnTo = initial.get('return');
  const returnProduct = returnTo ? readProductPage(returnTo) : null;
  const canWrite = role === 'admin' || role === 'warehouse';
  const [sku, setSku] = useState(initial.get('sku') ?? '');
  const [lotId, setLotId] = useState(initial.get('lot') ?? '');
  const [filter, setFilter] = useState(initial.get('filter') ?? '');
  const [page, setPage] = useState(0);
  const [modal, setModal] = useState<null | { kind: 'receipt' } | { kind: 'adjust' | 'hold'; lot: Lot }>(
    null,
  );
  const stockParams = new URLSearchParams({ sku, limit: '50', offset: String(50 * page) });
  if (lotId) stockParams.set('lot', lotId);
  if (filter) stockParams.set('filter', filter);
  const stock = useResource<{ items: Lot[]; movements: Movement[] }>('/admin/stock?' + stockParams, true);
  const exportUrl = prefix + '/admin/stock/export?' + (sku ? 'sku=' + encodeURIComponent(sku) + '&' : '');
  function done() {
    setModal(null);
    stock.reload();
  }
  return (
    <div className="live-stack">
      <Panel
        title="Stock lots"
        tools={
          <div className="button-row">
            {returnTo && returnProduct?.mode === 'edit' && <a className="text-link" href={returnTo}>Back to product</a>}
            <a className="text-link" href={exportUrl + 'view=lots'} download>
              Download stock CSV
            </a>
            {canWrite && (
              <ActionButton onClick={() => setModal({ kind: 'receipt' })}>Receive stock</ActionButton>
            )}
          </div>
        }
      >
        <div className="table-tools">
          <SearchBox
            label="Filter by exact SKU"
            placeholder="Filter by exact SKU"
            onChange={(q) => {
              setSku(q);
              setLotId('');
              setPage(0);
            }}
            value={sku}
          />
          <SelectField label="Stock view" required={false} value={filter} onChange={event => { setFilter(event.target.value); setLotId(''); setPage(0); }}>
            <option value="">All lots</option><option value="attention">Stock exceptions</option>
          </SelectField>
        </div>
        {lotId && <ActionButton variant="subtle" onClick={() => { setLotId(''); setPage(0); }}>Show all lots for this SKU</ActionButton>}
        {stock.data && stock.error && <LoadState error={stock.error} retry={stock.reload} stale />}
        {stock.data ? (
          <GridTable
            headings={['SKU / lot', 'Location', 'Quantity', 'Availability', 'Actions']}
            empty={stock.data.items.length ? undefined : 'No matching stock lots.'}
          >
            {stock.data.items.map((lot) => (
              <tr key={lot.id}>
                <td>
                  <strong>{lot.sku}</strong>
                  <small>{lot.lot}</small>
                  {lot.serial && <small>Serial {lot.serial}</small>}
                </td>
                <td>
                  {lot.location}
                  <small>{lot.expiry ? 'Expires ' + lot.expiry : 'No expiry recorded'}</small>
                </td>
                <td>
                  {lot.quantity}
                  <small>{lot.reserved} reserved</small>
                </td>
                <td>
                  <Tag value={availability(lot)} />
                </td>
                <td>
                  {canWrite && (
                    <div className="row-actions">
                      <button onClick={() => setModal({ kind: 'adjust', lot })}>Adjust</button>
                      <button onClick={() => setModal({ kind: 'hold', lot })}>
                        {lot.quarantined ? 'Release' : 'Quarantine'}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </GridTable>
        ) : (
          <LoadState error={stock.error} retry={stock.reload} />
        )}
      </Panel>
      {stock.data && (
        <Panel
          title="Movement history"
          tools={
            <a className="text-link" href={exportUrl + 'view=movements'} download>
              Download movements CSV
            </a>
          }
        >
          <GridTable
            headings={['Time / SKU', 'Lot / serial', 'Movement', 'Units', 'Reference / reason']}
            empty={stock.data.movements.length ? undefined : 'No movements recorded.'}
          >
            {stock.data.movements.map(m => (
              <tr key={m.id}>
                <td>
                  {m.sku}
                  <small>{new Date(m.createdAt).toLocaleString('en-GB')}</small>
                </td>
                <td>
                  {m.lot || m.lotId}
                  <small>{m.serial}</small>
                </td>
                <td>{m.type}</td>
                <td>{m.quantity}</td>
                <td>
                  {m.reason}
                  {m.orderId &&
                    (role === 'catalogue' ? (
                      <small>{m.orderId}</small>
                    ) : (
                      <a className="text-link" href={'#orders/' + encodeURIComponent(m.orderId)}>
                        Open order
                      </a>
                    ))}
                </td>
              </tr>
            ))}
          </GridTable>
          {(page > 0 || stock.data.items.length === 50 || stock.data.movements.length === 50) && (
            <div className="pager">
              <span>Lots and movements · page {page + 1}</span>
              <button disabled={page === 0} onClick={() => setPage((n) => n - 1)}>
                Previous
              </button>
              <button
                disabled={Math.max(stock.data.items.length, stock.data.movements.length) < 50}
                onClick={() => setPage((n) => n + 1)}
              >
                Next
              </button>
            </div>
          )}
        </Panel>
      )}
      {modal && (
        <Editor
          title={
            modal.kind === 'receipt'
              ? 'Receive stock'
              : modal.kind === 'adjust'
                ? 'Adjust stock'
                : modal.lot.quarantined
                  ? 'Release lot'
                  : 'Quarantine lot'
          }
          close={() => setModal(null)}
        >
          {modal.kind === 'receipt' ? (
            <Receipt sku="" done={done} />
          ) : (
            <TaskForm
              submit="Record movement"
              action={async (f) => {
                const base = '/admin/stock/' + encodeURIComponent(modal.lot.id);
                if (modal.kind === 'adjust')
                  await save(base + '/adjust', {
                    delta: Number(f.get('delta')),
                    reason: formText(f, 'reason'),
                  });
                else
                  await save(base + '/quarantine', {
                    quarantined: !modal.lot.quarantined,
                    reason: formText(f, 'reason'),
                  });
                done();
              }}
            >
              <p>
                {modal.lot.sku} · {modal.lot.lot}
              </p>
              {modal.kind === 'adjust' && (
                <Field label="Change in units (+ or −)" name="delta" type="number" step="1" required />
              )}
              <Field label="Movement reason" name="reason" required />
            </TaskForm>
          )}
        </Editor>
      )}
    </div>
  );
}

function StaffOrder({ id, role, refresh, refundId }: { id: string; role: string; refresh: () => void; refundId?: string }) {
  const path = '/admin/orders/' + encodeURIComponent(id);
  const request = useResource<{ order: StaffOrderRecord; pendingRefunds?: PendingRefund[] }>(path);
  const refunds = request.data?.pendingRefunds ?? [];
  const [financialMessage, setFinancialMessage] = useState('');
  const [returnedLot, setReturnedLot] = useState('');
  const order = request.data?.order;
  if (!order) return <LoadState error={request.error} retry={request.reload} />;
  const balance = order.totalPence - order.refundedPence;
  const refundStep = majorUnits(1, order.currency);
  const shipments = order.shipments || [];
  const shipped = new Map<string, number>();
  for (const shipment of shipments)
    for (const line of shipment.lines) shipped.set(line.sku, (shipped.get(line.sku) || 0) + line.quantity);
  const remaining = order.lines
    .map((line) => ({ ...line, quantity: line.quantity - (shipped.get(line.sku) || 0) }))
    .filter((line) => line.quantity > 0);
  const eligibleReturns = order.allocations.filter((a) => a.shipped > a.returned);
  const selectedLot = eligibleReturns.find((a) => a.lotId === returnedLot) ?? eligibleReturns[0];
  const canPack =
    ['admin', 'warehouse'].includes(role) &&
    ['paid', 'dispatched', 'partially_refunded'].includes(order.status);
  function updated() {
    request.reload();
    refresh();
  }
  return (
    <div className="live-stack">
      <div className="order-summary">
        <strong>{order.reference}</strong>
        <Tag value={order.status} />
        <strong>{money(order.totalPence,order.currency)}</strong>
      </div>
      {['admin','finance'].includes(role) && <a className="text-link"
        href={'#activity?' + new URLSearchParams({ area: 'orders', action: 'refund', q: order.reference })}>View refund activity</a>}
      <dl className="record-details">
        <div>
          <dt>Recipient</dt>
          <dd>{order.name}</dd>
        </div>
        <div>
          <dt>Contact</dt>
          <dd>{order.email}</dd>
        </div>
        <div>
          <dt>Deliver to</dt>
          <dd>
            {order.address}, {order.postcode} · {order.territory}
          </dd>
        </div>
        <div>
          <dt>Delivery</dt>
          <dd>
            {order.delivery} · {money(order.shippingPence,order.currency)}
          </dd>
        </div>
        <div>
          <dt>Payment</dt>
          <dd>{order.provider}</dd>
        </div>
        <div>
          <dt>Included VAT</dt>
          <dd>{money(order.taxPence,order.currency)}</dd>
        </div>
        <div>
          <dt>Refunded</dt>
          <dd>{money(order.refundedPence,order.currency)}</dd>
        </div>
        {order.tracking && (
          <div>
            <dt>Tracking</dt>
            <dd>
              {order.carrier} · {order.tracking}
            </dd>
          </div>
        )}
        {order.returnReason && (
          <div>
            <dt>Return requested</dt>
            <dd>{order.returnReason}</dd>
          </div>
        )}
      </dl>
      <GridTable headings={['Order line', 'Units', 'Unit price']}>
        {order.lines.map((l) => (
          <tr key={l.sku}>
            <td>
              <strong>{l.name}</strong>
              <small>
                {l.sku} · {l.pack}
              </small>
            </td>
            <td>{l.quantity}</td>
            <td>{money(l.unitPence,order.currency)}</td>
          </tr>
        ))}
      </GridTable>
      {order.allocations.length > 0 && (
        <details>
          <summary>Inventory allocations</summary>
          <GridTable headings={['SKU / lot', 'Location / serial', 'Allocated', 'Shipped', 'Returned']}>
            {order.allocations.map((a) => (
              <tr key={a.lotId}>
                <td>
                  <a className="text-link" href={'#stock?' + new URLSearchParams({ sku: a.sku, lot: a.lotId })}>{a.sku}</a>
                  <small>{a.lot}</small>
                </td>
                <td>
                  {a.location}
                  <small>{a.serial}</small>
                </td>
                <td>{a.allocated}</td>
                <td>{a.shipped}</td>
                <td>{a.returned}</td>
              </tr>
            ))}
          </GridTable>
        </details>
      )}
      {canPack && (
        <>
          <ActionButton variant="default" onClick={() => window.print()}>
            Print pick and pack sheet
          </ActionButton>
          {createPortal(
            <section className="packing-sheet">
              <h1>Pick and pack sheet</h1>
              <h2>{order.reference}</h2>
              <p>
                {order.name}
                <br />
                {order.address}
                <br />
                {order.postcode} · {order.territory}
              </p>
              <p>Delivery service · {order.delivery}</p>
              <table>
                <thead>
                  <tr>
                    {['SKU / product', 'Lot / serial', 'Location', 'Allocated', 'Still to ship'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {order.allocations.map((a) => (
                    <tr key={a.lotId}>
                      <td>
                        {a.sku}
                        <br />
                        {order.lines.find((l) => l.sku === a.sku)?.name}
                      </td>
                      <td>
                        {a.lot}
                        {a.serial && (
                          <>
                            <br />
                            {a.serial}
                          </>
                        )}
                      </td>
                      <td>{a.location}</td>
                      <td>{a.allocated}</td>
                      <td>{a.allocated - a.shipped}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shipments.map((s) => (
                <p key={s.id}>
                  {s.carrier} · {s.tracking} · {s.lines.map((l) => l.sku + ' × ' + l.quantity).join(', ')}
                </p>
              ))}
            </section>,
            document.body,
          )}
        </>
      )}
      {shipments.length > 0 && (
        <GridTable headings={['Shipment', 'Contents']}>
          {shipments.map((s) => (
            <tr key={s.id}>
              <td>
                {s.carrier}
                <small>{s.tracking}</small>
              </td>
              <td>{s.lines.map((line) => line.sku + ' × ' + line.quantity).join(', ')}</td>
            </tr>
          ))}
        </GridTable>
      )}
      {['admin', 'warehouse'].includes(role) &&
        ['paid', 'partially_refunded'].includes(order.status) &&
        remaining.length > 0 && (
          <section className="subform">
            <h3>Dispatch order</h3>
            <TaskForm
              key={shipments.length}
              submit="Confirm dispatch"
              action={async (f) => {
                const lines = remaining
                  .map((l) => ({ sku: l.sku, quantity: Number(f.get('ship:' + l.sku)) }))
                  .filter((l) => l.quantity > 0);
                if (!lines.length) throw Error('Choose at least one unit to dispatch.');
                await saveIntent(path + '/dispatch', {
                  carrier: formText(f, 'carrier'),
                  tracking: formText(f, 'tracking'),
                  lines,
                });
                updated();
              }}
            >
              {remaining.map((l) => (
                <Field
                  key={l.sku}
                  label={'Units to ship · ' + l.sku}
                  name={'ship:' + l.sku}
                  type="number"
                  min="0"
                  max={l.quantity}
                  step="1"
                  defaultValue={l.quantity}
                  required
                />
              ))}
              <Field label="Carrier" name="carrier" required />
              <Field label="Tracking reference" name="tracking" required />
            </TaskForm>
          </section>
        )}
      {['admin', 'warehouse'].includes(role) && order.returnReason && selectedLot && (
        <section className="subform">
          <h3>Receive returned stock</h3>
          <TaskForm
            submit="Receive into quarantine"
            success="Returned stock received into quarantine."
            action={async (f) => {
              await saveIntent(path + '/receive-return', {
                sku: selectedLot.sku,
                lotId: selectedLot.lotId,
                quantity: Number(f.get('quantity')),
              });
              updated();
            }}
          >
            <label className="live-field">
              Shipped lot or serial
              <select
                aria-label="Shipped lot or serial"
                value={selectedLot.lotId}
                onChange={(e) => setReturnedLot(e.target.value)}
                required
              >
                {eligibleReturns.map((a) => (
                  <option key={a.lotId} value={a.lotId}>
                    {a.sku} · {a.lot}
                    {a.serial && ' · ' + a.serial} · {a.shipped - a.returned} remaining
                  </option>
                ))}
              </select>
            </label>
            <Field
              label="Returned units"
              name="quantity"
              type="number"
              min="1"
              max={selectedLot.shipped - selectedLot.returned}
              step="1"
              required
            />
          </TaskForm>
        </section>
      )}
      {financialMessage && (
        <p role="status" className="live-message">
          {financialMessage}
        </p>
      )}
      {refunds.length ? <section className="subform">
        <h3>Pending refunds</h3>
        {refunds.map(refund => <div key={refund.id} id={refund.id === refundId ? 'selected-refund' : undefined} className="order-pending-refund">
          <strong>{money(refund.amount,order.currency)}</strong> <span>{refund.reason}</span>
          <RefundStatusForm refund={refund} reload={() => { request.reload(); refresh(); }} />
        </div>)}
      </section> : null}
      {['admin', 'finance'].includes(role) &&
        ['paid', 'paid_hold', 'dispatched', 'return_requested', 'partially_refunded'].includes(
          order.status,
        ) &&
        balance > 0 && (
          <section className="subform">
            <h3>Refund payment</h3>
            <TaskForm
              key={balance}
              submit="Issue refund"
              action={async (f) => {
                const result = await saveIntent(path + '/refund', {
                  amountPence: Math.round(Number(f.get('amount')) / refundStep),
                  reason: formText(f, 'reason'),
                });
                setFinancialMessage(
                  result.pending ? 'The provider is processing this refund.' : 'Refund recorded.',
                );
                updated();
              }}
            >
              <Field
                label={'Refund amount (' + (order.currency ?? 'GBP') + ')'}
                name="amount"
                type="number"
                min={refundStep}
                max={majorUnits(balance, order.currency)}
                step={refundStep}
                required
              />
              <Field label="Refund reason" name="reason" required />
            </TaskForm>
          </section>
        )}
    </div>
  );
}

export function Orders({ role, finance = false, route = '#orders' }: { role: string; finance?: boolean; route?: string }) {
  const [path, raw] = route.split('?');
  const links = new URLSearchParams(raw);
  const match = /^#(?:orders|finance\/refunds)\/([a-zA-Z0-9-]+)$/.exec(path);
  const [query, setQuery] = useState(links.get('q') ?? '');
  const [status, setStatus] = useState(links.get('status') ?? '');
  const [page, setPage] = useState(() => Math.max(0, Math.min(400000, Math.floor(Number(links.get('page')) || 0))));
  const params = new URLSearchParams({ q: query, status, limit: '25', offset: String(25 * page) });
  const orders = useResource<{ orders: Order[]; total: number }>(match ? '' : '/admin/orders?' + params, true);
  const rows = orders.data?.orders || [];
  if (match) {
    const [id] = match.slice(1);
    const refund = links.get('refund') ?? undefined;
    const from = links.get('from');
    links.delete('refund');
    links.delete('from');
    const back = from === 'finance' ? '#finance' : from === 'payments' ? '#finance/payments'
      : path.startsWith('#finance') ? '#finance/refunds' : '#orders' + (links.size ? '?' + links : '');
    return <Editor title="Order record" description="Order details" close={() => { location.hash = back; }}>
      <StaffOrder id={id} role={role} refundId={refund} refresh={orders.reload} />
    </Editor>;
  }
  return (
    <Panel
      title={finance ? 'Payment reconciliation' : 'Order queue'}
      tools={
        finance ? (
          <ActionLink href={prefix + '/admin/finance/export'} download>
            Download finance CSV
          </ActionLink>
        ) : (
          <ActionButton variant="default" onClick={orders.reload}>
            Refresh
          </ActionButton>
        )
      }
    >
      <div className="table-tools">
        <SearchBox
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(0);
          }}
          label="Search orders"
          placeholder="Order reference or customer"
        />
        <label className="live-field">
          Order status
          <select
            aria-label="Order status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
          >
            <option value="">All statuses</option>
            {[
              'pending',
              'paid',
              'paid_hold',
              'dispatched',
              'return_requested',
              'partially_refunded',
              'refunded',
              'cancelled',
              'expired',
            ].map((s) => (
              <option key={s} value={s}>
                {s.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </label>
      </div>
      {orders.data && orders.error && <LoadState error={orders.error} retry={orders.reload} stale />}
      {orders.data ? (
        <>
          <GridTable
            headings={['Order', 'Status', 'Total', finance ? 'Refunded' : 'Delivery', 'Details']}
            empty={rows.length ? undefined : 'No matching orders.'}
          >
            {rows.map((o) => (
              <tr key={o.id}>
                <td>
                  <strong>{o.reference}</strong>
                  <small>{o.name}</small>
                </td>
                <td>
                  <Tag value={o.status} />
                </td>
                <td>{money(o.totalPence,o.currency)}</td>
                <td>{finance ? money(o.refundedPence,o.currency) : o.delivery}</td>
                <td>
                  <a className="text-action" href={'#orders/' + encodeURIComponent(o.id) + (finance
                    ? '?from=finance' : '?' + new URLSearchParams({ q: query, status, page: String(page) }))}>Open order</a>
                </td>
              </tr>
            ))}
          </GridTable>
          <div className="pager">
            <span>
              {orders.data.total} matching {orders.data.total === 1 ? 'order' : 'orders'}
            </span>
            <button disabled={page === 0} onClick={() => setPage((n) => n - 1)}>
              Previous
            </button>
            <button disabled={(page + 1) * 25 >= orders.data.total} onClick={() => setPage((n) => n + 1)}>
              Next
            </button>
          </div>
        </>
      ) : (
        <LoadState error={orders.error} retry={orders.reload} />
      )}
    </Panel>
  );
}

interface Application {
  id: string;
  name: string;
  email: string;
  organisation: string;
  registration: string;
  status: string;
  entitlements?: string[];
}
export function Professionals({ role, route = '#professionals' }: { role: string; route?: string }) {
  const query = new URLSearchParams(route.split('?')[1]);
  const queue = useResource<{ applications: Application[] }>('/admin/professionals', true);
  const [selectedId, setSelected] = useState<string | null>(query.get('application'));
  const [statusFilter, setStatusFilter] = useState(query.get('status') ?? '');
  const selected = queue.data?.applications.find(item => item.id === selectedId);
  const rows = queue.data?.applications.filter(item => !statusFilter || item.status === statusFilter) ?? [];
  return (
    <Panel
      title="Professional applications"
      tools={
        <ActionButton variant="default" onClick={queue.reload}>
          Refresh
        </ActionButton>
      }
    >
      <div className="table-tools"><SelectField label="Application status" required={false}
        value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
        <option value="">All applications</option><option value="pending">Pending review</option>
        <option value="approved">Approved</option><option value="rejected">Rejected</option><option value="revoked">Revoked</option>
      </SelectField></div>
      {queue.data && queue.error && <LoadState error={queue.error} retry={queue.reload} stale />}
      {queue.data ? (
        <GridTable
          headings={['Applicant', 'Organisation', 'Status', 'Record']}
          empty={rows.length ? undefined : 'No applications match this view.'}
        >
          {rows.map((a) => (
            <tr key={a.id}>
              <td>
                <strong>{a.name}</strong>
                <small>{a.email}</small>
              </td>
              <td>{a.organisation}</td>
              <td>
                <Tag value={a.status} />
              </td>
              <td>
                <button className="text-action" onClick={() => setSelected(a.id)}>
                  Open record
                </button>
              </td>
            </tr>
          ))}
        </GridTable>
      ) : (
        <LoadState error={queue.error} retry={queue.reload} />
      )}
      {selected && (
        <Editor title={selected.name} description={selected.email} close={() => setSelected(null)}>
          <dl className="record-details">
            <div>
              <dt>Organisation</dt>
              <dd>{selected.organisation}</dd>
            </div>
            <div>
              <dt>Registration</dt>
              <dd>{selected.registration}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <Tag value={selected.status} />
              </dd>
            </div>
          </dl>
          {['catalogue', 'admin'].includes(role) && (
            <TaskForm
              submit="Record decision"
              action={async (f) => {
                const entitlements = formText(f, 'entitlements')
                  .split(',')
                  .map((code) => code.trim())
                  .filter(Boolean);
                await save('/admin/professionals/' + encodeURIComponent(selected.id), {
                  status: formText(f, 'status'),
                  entitlements,
                });
                setSelected(null);
                queue.reload();
              }}
            >
              <label className="live-field">
                Decision
                <select aria-label="Decision" name="status" required defaultValue="">
                  <option value="" disabled>
                    Select a decision
                  </option>
                  {['approved', 'rejected', 'revoked'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <Field
                label="Granted entitlement codes (comma-separated)"
                name="entitlements"
                defaultValue={selected.entitlements?.join(', ')}
              />
            </TaskForm>
          )}
        </Editor>
      )}
    </Panel>
  );
}
