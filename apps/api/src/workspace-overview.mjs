import { field } from './util.mjs';
import { formatMoney } from '@silver-medical/contracts/money';

const all = ['admin', 'catalogue', 'warehouse', 'finance', 'support'];
const orderRoles = ['admin', 'warehouse', 'finance', 'support'];
const warehouseRoles = ['admin', 'warehouse'];
const catalogueRoles = ['admin', 'catalogue'];
const financeRoles = ['admin', 'finance'];

const catalogueHref = (parameters) => '#catalogue?' + new URLSearchParams(parameters);
const stockHref = (sku, lot) => '#stock?' + new URLSearchParams({ sku, lot });
const orderHref = (id, prefix = '#orders/') => prefix + encodeURIComponent(id);
const productDetails = (row) => [row.sku, row.pack].filter(Boolean).join(' · ');
const productHref = (row, role, returnTo) => catalogueRoles.includes(role)
  ? '#catalogue/edit/' + encodeURIComponent(row.sku) + (returnTo ? '?' + new URLSearchParams({ return: returnTo }) : '')
  : catalogueHref({ q: row.sku });

function row(id, label, detail, href) {
  return { id, label, detail, href };
}

const queues = [
  {
    id: 'catalogue', label: 'Catalogue drafts', roles: catalogueRoles,
    href: '#catalogue?status=draft',
    select: 'sku,name,pack', from: "catalog_products WHERE status='draft'",
    order: 'updated_at ASC,sku',
    item: (record, role) => row(record.sku, record.name, productDetails(record), productHref(record, role, '#catalogue?status=draft')),
  },
  {
    id: 'dispatch', label: 'Orders waiting to ship', roles: warehouseRoles,
    href: '#orders?status=paid',
    select: 'id,reference,delivery', from: "orders WHERE status='paid'",
    order: 'created_at ASC,id',
    item: (record) => row(record.id, record.reference, record.delivery === 'express' ? 'Express delivery' : 'Standard delivery', orderHref(record.id)),
  },
  {
    id: 'stock', label: 'Stock exceptions', roles: warehouseRoles,
    href: '#stock?filter=attention',
    select: 'l.id,l.sku,l.lot,l.quarantined,p.name',
    from: "catalog_lots l JOIN catalog_products p ON p.sku=l.sku WHERE l.quantity>0 AND (l.quarantined=1 OR (l.expiry<>'' AND l.expiry<?))",
    parameters: () => [new Date().toISOString().slice(0, 10)],
    order: 'l.created_at ASC,l.id',
    item: (record) => row(record.id, record.name, [record.lot || record.sku, record.quarantined ? 'Quarantined' : 'Expired'].join(' · '), stockHref(record.sku, record.id)),
  },
  {
    id: 'professionals', label: 'Professional reviews', roles: ['admin', 'catalogue', 'support'],
    href: '#professionals?status=pending',
    select: 'id,name,organisation', from: "app_users WHERE realm='customer' AND professional_status='pending'",
    order: 'created_at ASC,id',
    item: (record) => row(record.id, record.organisation || record.name, record.organisation ? record.name : 'Professional application', '#professionals?' + new URLSearchParams({ status: 'pending', application: record.id })),
  },
  {
    id: 'refunds', label: 'Pending refunds', roles: financeRoles,
    href: '#finance/refunds',
    select: 'r.id,r.order_id,r.amount,o.reference,o.currency', from: "refund_requests r JOIN orders o ON o.id=r.order_id WHERE r.state='pending'",
    order: 'r.created_at ASC,r.id',
    item: (record) => row(record.id, record.reference, formatMoney(record.amount,record.currency) + ' pending', orderHref(record.order_id, '#finance/refunds/') + '?' + new URLSearchParams({ refund: record.id })),
  },
  {
    id: 'payments', label: 'Payments to check', roles: financeRoles,
    href: '#finance/payments',
    select: 'o.id,o.reference',
    from: "orders o JOIN provider_orders p ON p.order_id=o.id WHERE o.status='pending' AND o.expires_at<?",
    parameters: () => [new Date().toISOString()],
    order: 'o.expires_at ASC,o.id',
    item: (record) => row(record.id, record.reference, 'Provider confirmation overdue', orderHref(record.id)),
  },
  {
    id: 'mail', label: 'Failed service emails', roles: ['admin'],
    href: '#system/mail',
    select: 'id,subject', from: "service_messages WHERE state='failed'",
    order: 'created_at ASC,id',
    item: (record) => row(record.id, record.subject, 'Delivery failed', '#system/mail?' + new URLSearchParams({ message: record.id })),
  },
];

const searches = [
  {
    id: 'products', label: 'Products', roles: all,
    select: 'sku,name,pack', from: 'catalog_products', columns: ['sku', 'name', 'manufacturer_ref'],
    order: 'LOWER(name),sku',
    item: (record, role) => row(record.sku, record.name, productDetails(record), productHref(record, role)),
  },
  {
    id: 'orders', label: 'Orders', roles: orderRoles,
    select: 'id,reference,status', from: 'orders', columns: ['reference', 'id'],
    order: 'created_at DESC,id',
    item: (record) => row(record.id, record.reference, record.status.replaceAll('_', ' '), orderHref(record.id)),
  },
  {
    id: 'lots', label: 'Stock lots', roles: ['admin', 'catalogue', 'warehouse'],
    select: 'l.id,l.lot,l.sku,l.location,s.serial',
    from: 'catalog_lots l LEFT JOIN catalog_lot_serials s ON s.lot_id=l.id',
    columns: ['l.sku', 'l.lot', 's.serial'],
    order: 'l.created_at DESC,l.id',
    item: (record) => row(record.id, record.lot || record.sku, [record.sku, record.serial, record.location].filter(Boolean).join(' · '), stockHref(record.sku, record.id)),
  },
];

export default async function workspaceOverviewRoutes(app) {
  const preHandler = app.requireStaff();
  app.get('/admin/workspace/overview', { preHandler }, async ({ staff }) => ({
    queues: await Promise.all(queues.filter(queue => queue.roles.includes(staff.role)).map(async queue => {
      const records = await app.db.all(
        `SELECT ${queue.select},COUNT(*) OVER() AS total FROM ${queue.from} ORDER BY ${queue.order} LIMIT 4`,
        queue.parameters?.() ?? [],
      );
      return {
        id: queue.id, label: queue.label, href: queue.href,
        count: Number(records[0]?.total ?? 0), items: records.map(record => queue.item(record, staff.role)),
      };
    })),
  }));

  app.get('/admin/workspace/search', { preHandler }, async ({ staff, query }) => {
    const term = field(query.q, 'search term', 120).toLowerCase();
    if (term.length < 2) return { groups: [] };
    const pattern = '%' + term.replace(/[!%_]/g, '!$&') + '%';
    const groups = await Promise.all(searches.filter(group => group.roles.includes(staff.role)).map(async group => {
      const conditions = group.columns.map(column => `LOWER(${column}) LIKE ? ESCAPE '!'`).join(' OR ');
      const records = await app.db.all(
        `SELECT ${group.select} FROM ${group.from} WHERE ${conditions} ORDER BY ${group.order} LIMIT 6`,
        group.columns.map(() => pattern),
      );
      return { id: group.id, label: group.label, items: records.map(record => group.item(record, staff.role)) };
    }));
    return { groups };
  });
}
