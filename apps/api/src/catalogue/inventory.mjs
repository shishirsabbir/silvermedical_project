import { randomUUID, createHash } from 'node:crypto';
import { fail, getProduct, integer, quoteProduct, string, today } from './products.mjs';
import { csv } from '../util.mjs';

async function move(tx, lotId, sku, type, quantity, actor, reason='', orderId='') {
  await tx.run(`INSERT INTO catalog_movements(id,lot_id,sku,type,quantity,actor,reason,order_id,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`,[randomUUID(),lotId,sku,type,quantity,actor,reason,orderId,new Date().toISOString()]);
}

export async function receive(tx,input,actor,requestKey) {
  const sku = string(input.sku,'SKU',80).toUpperCase();
  const quantity = integer(input.quantity,'quantity',1,1000000);
  const lot = string(input.lot,'lot',120);
  const serial = string(input.serial ?? '','serial number',120,false);
  if (serial && quantity!==1) fail(400,'Receive one unit for each serial number');
  const location = string(input.location,'location',120);
  const expiry = input.expiry || '';
  if (expiry && (typeof expiry !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)
    || Number.isNaN(Date.parse(expiry)) || new Date(expiry).toISOString().slice(0,10)!==expiry)) fail(400,'Invalid expiry date');
  const product = await getProduct(tx,sku,{staff:true,bySku:true});
  const lane = string(input.supplyLane ?? '','supply lane',96,false);
  const policy = product.catalogue?.skus[0].inventoryPolicy;
  if (policy?.expiryTracking && !expiry) fail(400,'This SKU requires an expiry date at receipt');
  if (policy?.tracking.includes('serial') && !serial) fail(400,'This SKU requires a serial number at receipt');
  if (policy && !product.catalogue.supplyLanes?.some(row=>row.id===lane && row.status==='approved')) fail(400,'Choose an approved supply lane for this SKU');
  const id = randomUUID();
  const parts=[sku,quantity,lot,location,expiry];
  if (serial) parts.push(serial);
  if (lane) parts.push('lane:'+lane);
  const fingerprint = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  if (requestKey) {
    string(requestKey,'receipt reference',160);
    const previous = await tx.get('SELECT fingerprint,lot_id FROM catalog_receipt_keys WHERE id=?',[requestKey]);
    if (previous) {
      if (previous.fingerprint !== fingerprint) fail(409,'Receipt reference is already used for a different receipt');
      return {id:previous.lot_id,sku,duplicate:true};
    }
  }
  if (product.fulfilmentMethod === 'dropshipping') fail(409,'Dropshipping products do not receive warehouse stock.');
  await tx.run('INSERT INTO catalog_lots(id,sku,lot,location,expiry,quantity,created_at) VALUES(?,?,?,?,?,?,?)',
    [id,sku,lot,location,expiry,quantity,new Date().toISOString()]);
  if (lane) await tx.run('INSERT INTO catalog_lot_lanes(lot_id,lane_id) VALUES (?,?)',[id,lane]);
  if (serial) {
    const saved=await tx.run('INSERT INTO catalog_lot_serials(lot_id,sku,serial,is_receipt) VALUES(?,?,?,1) ON CONFLICT DO NOTHING',[id,sku,serial]);
    if (!saved.changes) fail(409,'This SKU and serial number have already been received');
  }
  await move(tx,id,sku,'receipt',quantity,actor);
  if (requestKey) {
    const saved = await tx.run('INSERT INTO catalog_receipt_keys(id,fingerprint,lot_id) VALUES(?,?,?) ON CONFLICT DO NOTHING',[requestKey,fingerprint,id]);
    if (!saved.changes) fail(409,'Receipt was submitted concurrently; retry using the same reference');
  }
  return {id,sku,duplicate:false};
}

export async function reserveStock(tx,orderId,sku,quantity,context) {
  integer(quantity,'reservation quantity',1,1000000);
  // Lock product policy on PostgreSQL while reserving its lots. SQLite serialises the write transaction.
  await tx.run('UPDATE catalog_products SET version=version WHERE sku=?',[sku]);
  const p = await quoteProduct(tx,sku,{...context,quantity});
  const existing = await tx.get('SELECT SUM(quantity) AS total FROM catalog_allocations WHERE order_id=? AND sku=?',[orderId,sku]);
  if (existing.total !== null) fail(409,'Stock was already reserved for this order line');
  const lots = await tx.all(`SELECT l.*, s.lane_id FROM catalog_lots l LEFT JOIN catalog_lot_lanes s ON s.lot_id=l.id
    WHERE l.sku=? AND quantity>reserved AND quarantined=0
    AND (expiry='' OR expiry>=?) ORDER BY CASE WHEN expiry='' THEN 1 ELSE 0 END,expiry,created_at,l.id`,[sku,today()]);
  let remaining = quantity;
  for (const lot of lots) {
    if (!eligibleLot(p,lot)) continue;
    const take = Math.min(remaining,lot.quantity-lot.reserved);
    const updated = await tx.run(`UPDATE catalog_lots SET reserved=reserved+? WHERE id=?
      AND quantity-reserved>=? AND quarantined=0 AND (expiry='' OR expiry>=?)`,[take,lot.id,take,today()]);
    if (!updated.changes) fail(409,'Stock changed during reservation. Refresh the quote.');
    await tx.run('INSERT INTO catalog_allocations(order_id,lot_id,sku,quantity) VALUES(?,?,?,?)',[orderId,lot.id,sku,take]);
    await move(tx,lot.id,sku,'reserve',take,'checkout','',orderId);
    remaining -= take;
    if (!remaining) break;
  }
  if (remaining) fail(409,'Insufficient available stock for '+sku);
  return p;
}
async function allocations(tx,orderId) {
  return tx.all(`SELECT a.*,l.quarantined,l.expiry,l.lot, t.lane_id,COALESCE(s.serial,'') AS serial FROM catalog_allocations a
    JOIN catalog_lots l ON l.id=a.lot_id LEFT JOIN catalog_lot_serials s ON s.lot_id=l.id
    LEFT JOIN catalog_lot_lanes t ON t.lot_id=l.id
    WHERE a.order_id=? ORDER BY a.sku,l.expiry,l.created_at,l.id`,[orderId]);
}
function eligibleLot(product,lot) {
  if (!product.allowedSupplyLanes) return true;
  const policy = product.catalogue.skus[0].inventoryPolicy;
  return product.allowedSupplyLanes.includes(lot.lane_id) && (!policy.expiryTracking || Boolean(lot.expiry));
}
export async function validateReservation(tx,orderId,context) {
  const rows = await allocations(tx,orderId);
  if (!rows.length) fail(409,'Order has no stock reservation');
  for (const row of rows) {
    await tx.run('UPDATE catalog_products SET version=version WHERE sku=?',[row.sku]);
    const product = await quoteProduct(tx,row.sku,context);
    const ok = await tx.run(`UPDATE catalog_lots SET reserved=reserved WHERE id=? AND quarantined=0 AND (expiry='' OR expiry>=?)`,[row.lot_id,today()]);
    if (!eligibleLot(product,row) || !ok.changes || row.released || row.quantity === row.shipped) fail(409,'The reservation is no longer eligible');
  }
}
export async function releaseStock(tx,orderId) {
  for (const a of await allocations(tx,orderId)) {
    const n = a.quantity-a.released-a.shipped;
    if (!n) continue;
    const changed = await tx.run('UPDATE catalog_allocations SET released=released+? WHERE order_id=? AND lot_id=? AND quantity-shipped-released>=?',
      [n,orderId,a.lot_id,n]);
    if (!changed.changes) fail(409,'Reservation changed concurrently');
    await tx.run('UPDATE catalog_lots SET reserved=reserved-? WHERE id=?',[n,a.lot_id]);
    await move(tx,a.lot_id,a.sku,'release',n,'checkout','',orderId);
  }
}
export async function dispatchStock(tx,orderId,lines,context) {
  const requested = new Map();
  if (lines !== undefined) {
    if (!Array.isArray(lines) || !lines.length) fail(400,'Provide shipment lines');
    for (const line of lines) {
      if (requested.has(line.sku)) fail(400,'Duplicate shipment SKU');
      requested.set(line.sku,integer(line.quantity,'dispatch quantity',1,1000000));
    }
  }
  const shipped = [];
  for (const a of await allocations(tx,orderId)) {
    const held = a.quantity-a.released-a.shipped;
    const n = lines ? Math.min(requested.get(a.sku) ?? 0,held) : held;
    if (!n) continue;
    const product = context ? await quoteProduct(tx,a.sku,context) : await getProduct(tx,a.sku,{staff:true,bySku:true});
    if (product.status !== 'approved' || !eligibleLot(product,a)) fail(409,'Product or lot is held from dispatch');
    const lot = await tx.run(`UPDATE catalog_lots SET quantity=quantity-?,reserved=reserved-?
      WHERE id=? AND quarantined=0 AND reserved>=? AND (expiry='' OR expiry>=?)`,[n,n,a.lot_id,n,today()]);
    if (!lot.changes) fail(409,'Allocated stock is held, expired or unavailable');
    const changed = await tx.run('UPDATE catalog_allocations SET shipped=shipped+? WHERE order_id=? AND lot_id=? AND quantity-released-shipped>=?',
      [n,orderId,a.lot_id,n]);
    if (!changed.changes) fail(409,'Allocation changed during dispatch');
    await move(tx,a.lot_id,a.sku,'dispatch',n,'fulfilment','',orderId);
    shipped.push({sku:a.sku,lotId:a.lot_id,lot:a.lot,serial:a.serial,quantity:n});
    if (lines) requested.set(a.sku,requested.get(a.sku)-n);
  }
  if ([...requested.values()].some(n=>n>0)) fail(409,'Shipment exceeds reserved units');
  return shipped;
}

export async function quarantineReturn(tx,orderId,sku,quantity,actor,lotId) {
  let remaining = integer(quantity,'returned quantity',1,1000000);
  const candidates=(await allocations(tx,orderId)).filter(a=>a.sku===sku && a.shipped>a.returned && (!lotId || a.lot_id===lotId));
  if (!lotId && candidates.length>1 && candidates.some(a=>a.serial)) fail(400,'Select the dispatched lot for the returned serial number');
  for (const a of candidates) {
    const n = Math.min(remaining,a.shipped-a.returned);
    const changed = await tx.run('UPDATE catalog_allocations SET returned=returned+? WHERE order_id=? AND lot_id=? AND shipped-returned>=?',
      [n,orderId,a.lot_id,n]);
    if (!changed.changes) fail(409,'Return allocation changed concurrently');
    const id = randomUUID();
    await tx.run(`INSERT INTO catalog_lots(id,sku,lot,location,expiry,quantity,quarantined,created_at)
      VALUES(?,?,?,'Returns quarantine',?,?,1,?)`,[id,sku,a.lot,a.expiry,n,new Date().toISOString()]);
    if (a.lane_id) await tx.run('INSERT INTO catalog_lot_lanes(lot_id,lane_id) VALUES (?,?)',[id,a.lane_id]);
    if (a.serial) await tx.run('INSERT INTO catalog_lot_serials(lot_id,sku,serial,is_receipt) VALUES(?,?,?,0)',[id,sku,a.serial]);
    await move(tx,id,sku,'return',n,actor,'Original lot '+a.lot_id,orderId);
    remaining -= n;
    if (!remaining) return;
  }
  fail(409,'Returned quantity exceeds outstanding shipped units');
}

export async function changeLot(tx,id,{delta,quarantined,reason},actor) {
  const lot = await tx.get('SELECT * FROM catalog_lots WHERE id=?',[id]);
  if (!lot) fail(404,'Stock lot not found');
  const note = string(reason,'reason',400);
  if (delta !== undefined) {
    integer(delta,'adjustment',-1000000,1000000);
    if (!delta) fail(400,'Adjustment must be nonzero');
    if (delta>0 && await tx.get('SELECT serial FROM catalog_lot_serials WHERE lot_id=?',[id])) {
      if (lot.quantity+delta>1 || await tx.get('SELECT lot_id FROM catalog_allocations WHERE lot_id=? AND shipped>0',[id])) {
        fail(409,'A serialized receipt can only contain its original single unit. Receive dispatched returns through the order.');
      }
    }
    const changed = await tx.run('UPDATE catalog_lots SET quantity=quantity+? WHERE id=? AND quantity+?>=reserved',[delta,id,delta]);
    if (!changed.changes) fail(409,'Adjustment would reduce stock below reserved quantity');
    await move(tx,id,lot.sku,'adjust',delta,actor,note);
  } else {
    if (typeof quarantined !== 'boolean') fail(400,'Provide a quarantine decision');
    await tx.run('UPDATE catalog_lots SET quarantined=? WHERE id=?',[Number(quarantined),id]);
    await move(tx,id,lot.sku,quarantined ? 'quarantine' : 'clear-hold',0,actor,note);
  }
}
export async function stockView(db,sku,limit=250,offset=0,{lot,filter}={}) {
  const predicates = [];
  const params = [];
  if (sku) { predicates.push('l.sku=?'); params.push(sku); }
  if (lot) { predicates.push('l.id=?'); params.push(string(lot,'lot ID',100)); }
  if (filter) {
    if (filter !== 'attention') fail(400,'Choose a valid stock view.');
    predicates.push("l.quantity>0 AND (l.quarantined=1 OR (l.expiry<>'' AND l.expiry<?))");
    params.push(new Date().toISOString().slice(0,10));
  }
  const where = predicates.length ? ' WHERE '+predicates.join(' AND ') : '';
  const lots = await db.all("SELECT l.*,COALESCE((SELECT s.serial FROM catalog_lot_serials s WHERE s.lot_id=l.id),'') AS serial FROM catalog_lots l"+where+' ORDER BY created_at DESC,id LIMIT ? OFFSET ?',[...params,limit,offset]);
  const movements = await db.all(`SELECT m.*,l.lot,COALESCE(s.serial,'') AS serial
    FROM catalog_movements m JOIN catalog_lots l ON l.id=m.lot_id
    LEFT JOIN catalog_lot_serials s ON s.lot_id=l.id`+where+' ORDER BY m.created_at DESC,m.id LIMIT ? OFFSET ?',[...params,limit,offset]);
  return {
    items:lots.map(r=>({id:r.id,sku:r.sku,lot:r.lot,serial:r.serial,location:r.location,expiry:r.expiry,
      quantity:r.quantity,reserved:r.reserved,quarantined:Boolean(r.quarantined)})),
    movements:movements.map(r=>({id:r.id,sku:r.sku,lotId:r.lot_id,lot:r.lot,serial:r.serial,type:r.type,quantity:r.quantity,reason:r.reason,
      actor:r.actor,orderId:r.order_id,createdAt:r.created_at})),
  };
}

export async function stockExport(db,query) {
  const view=query.view??'lots';
  if (!['lots','movements'].includes(view)) fail(400,'Choose lots or movements');
  const sku=query.sku?string(query.sku,'SKU',80):'';
  const base=" FROM catalog_lots l LEFT JOIN catalog_lot_serials s ON l.id=s.lot_id ";
  const filter=sku?' WHERE l.sku=?':'';
  const columns=['sku','lot_id','lot','serial','location','expiry'];
  let sql="SELECT l.sku,l.id AS lot_id,l.lot,COALESCE(s.serial,'') AS serial,l.location,l.expiry";
  if (view==='lots') {
    columns.push('quantity','reserved','quarantined','created_at');
    sql+=',l.quantity,l.reserved,l.quarantined,l.created_at'+base+filter+' ORDER BY l.sku,l.created_at,l.id';
  } else {
    columns.push('movement_id','type','quantity','order_id','actor','reason','created_at');
    sql+=',m.id AS movement_id,m.type,m.quantity,m.order_id,m.actor,m.reason,m.created_at'+base+
      ' JOIN catalog_movements m ON m.lot_id=l.id'+filter+' ORDER BY m.created_at,m.id';
  }
  const rows=await db.all(sql,sku?[sku]:[]);
  return csv([columns,...rows.map(r=>columns.map(c=>r[c]))]);
}
