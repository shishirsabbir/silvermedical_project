import sharp from 'sharp';
import { audit, fail, field, id, now } from './util.mjs';
import { mediaObjectKey } from './catalogue/media.mjs';
import { countryFlagHash } from './country-reference.mjs';

export { initCountries, loadCountryReference } from './country-reference.mjs';

const codePattern = /^[A-Z]{2}$/;
const uploadLimit = 3 * 1024 * 1024;
const countryJoins = `FROM workspace_countries c
  LEFT JOIN workspace_country_reference_flags f ON f.code=c.code
  LEFT JOIN workspace_country_flag_overrides o ON o.code=c.code`;
const countrySelect = `SELECT c.*,f.hash AS reference_hash,o.hash AS override_hash,o.source AS override_source,o.media_id ${countryJoins}`;

function safeCode(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function flagUrl(code, hash) {
  return hash ? `/api/v1/countries/${code}/flag?v=${hash.slice(0, 20)}` : null;
}

function countryRecord(row) {
  return {
    code: row.code, alpha3: row.alpha3, numericCode: row.numeric_code, name: row.name, slug: row.slug,
    region: row.region, subregion: row.subregion, timezones: JSON.parse(row.timezones), currencies: JSON.parse(row.currencies),
    tlds: JSON.parse(row.tlds), flagUrl: flagUrl(row.code, row.override_hash || row.reference_hash),
    flagSource: row.override_source ?? (row.reference_hash ? 'bundled' : null), hasBundledFlag: Boolean(row.reference_hash),
    referenceVersion: row.reference_version, revision: row.revision, updatedAt: row.updated_at,
  };
}

export async function getCountry(db, code) {
  const key = safeCode(code);
  if (!codePattern.test(key)) return null;
  const row = await db.get(countrySelect + ' WHERE c.code=?', [key]);
  return row ? countryRecord(row) : null;
}

function bounds(value, defaultValue, label, min, max) {
  const number = Number(value ?? defaultValue);
  if (!Number.isSafeInteger(number) || number < min || number > max) fail(400, `Choose a valid ${label}.`);
  return number;
}

function optional(value, label, max) {
  return value === undefined || value === null || value === '' ? '' : field(value, label, max);
}

function like(value) {
  return '%' + value.toLowerCase().replace(/[!%_]/g, '!$&') + '%';
}

export async function listCountries(db, { q, region, limit: size, offset: from } = {}) {
  const limit = bounds(size, 30, 'page size', 1, 250);
  const offset = bounds(from, 0, 'page offset', 0, 100000);
  const search = like(optional(q, 'search term', 120));
  const area = optional(region, 'region', 100);
  const tests = [], params = [];
  if (q) {
    tests.push("(LOWER(c.name) LIKE ? ESCAPE '!' OR LOWER(c.code) LIKE ? ESCAPE '!' OR LOWER(c.alpha3) LIKE ? ESCAPE '!' OR LOWER(c.numeric_code) LIKE ? ESCAPE '!')");
    params.push(search, search, search, search);
  }
  if (area) { tests.push('c.region=?'); params.push(area); }
  const where = tests.length ? ' WHERE ' + tests.join(' AND ') : '';
  const [rows, count, reference, regions] = await Promise.all([
    db.all(`${countrySelect}${where} ORDER BY LOWER(c.name),c.code LIMIT ? OFFSET ?`, [...params, limit, offset]),
    db.get(`SELECT COUNT(*) AS count FROM workspace_countries c${where}`, params),
    db.get('SELECT version,snapshot_date AS date FROM workspace_country_reference_state WHERE singleton=1'),
    db.all('SELECT DISTINCT region FROM workspace_countries WHERE region IS NOT NULL ORDER BY region'),
  ]);
  return { items: rows.map(countryRecord), total: Number(count.count), limit, offset, reference: reference ?? null, regions: regions.map((row) => row.region) };
}

function optionalPattern(value, label, pattern, max) {
  const text = optional(value, label, max);
  if (text && !pattern.test(text)) fail(400, `Enter a valid ${label}.`);
  return text;
}

function arrayValues(value, label, read, max = 30) {
  if (!Array.isArray(value) || value.length > max) fail(400, `Check the ${label}.`);
  return value.map(read);
}

function distinct(values, label, read = (value) => value) {
  if (new Set(values.map(read)).size !== values.length) fail(400, `Use unique ${label}.`);
  return values;
}

function metadata(input, current) {
  const merged = { ...current, ...input };
  const name = field(merged.name, 'country name', 120);
  const slug = optionalPattern(merged.slug, 'country slug', /^[a-z0-9]+(?:-[a-z0-9]+)*$/, 120) ||
    name.normalize('NFKD').toLowerCase().replace(/\p{Mark}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || current?.code.toLowerCase();
  const timezones = distinct(arrayValues(merged.timezones ?? [], 'timezones', (value) => {
    const zone = field(value, 'timezone', 80);
    if (current?.timezones.includes(zone)) return zone;
    if (!/^(?:UTC|GMT|[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) fail(400, `Use a named timezone (${zone}).`);
    try { new Intl.DateTimeFormat('en-GB', { timeZone: zone }); }
    catch { fail(400, `Use a valid timezone (${zone}).`); }
    return zone;
  }, 80), 'timezones');
  const tlds = distinct(arrayValues(merged.tlds ?? [], 'top-level domains', (value) => {
    const domain = field(value, 'top-level domain', 64).toLowerCase();
    if (!/^\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) fail(400, 'Use a top-level domain such as .uk.');
    return domain;
  }), 'top-level domains');
  const currencies = distinct(arrayValues(merged.currencies ?? [], 'currencies', (value) => {
    const code = field(value?.code, 'currency code', 3).toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) fail(400, 'Use a three-letter currency code.');
    return { code, name: field(value?.name, 'currency name', 100), symbol: optional(value?.symbol, 'currency symbol', 20),
      decimal_digits: bounds(value?.decimal_digits, 2, 'currency decimal precision', 0, 6) };
  }, 20), 'currency codes', (currency) => currency.code);
  const alpha3 = optionalPattern(typeof merged.alpha3 === 'string' ? merged.alpha3.toUpperCase() : merged.alpha3,
    'three-letter country code', /^[A-Z]{3}$/, 3);
  const numericCode = optionalPattern(merged.numericCode, 'three-digit country code', /^\d{3}$/, 3);
  return {
    name, slug: slug || safeCode(merged.code).toLowerCase(), alpha3, numericCode,
    region: optional(merged.region, 'region', 100) || null, subregion: optional(merged.subregion, 'subregion', 100) || null,
    timezones, currencies, tlds,
  };
}

function metadataValues(record) {
  return [record.alpha3, record.numericCode, record.name, record.slug, record.region, record.subregion,
    JSON.stringify(record.timezones), JSON.stringify(record.currencies), JSON.stringify(record.tlds)];
}

async function recordChange(tx, { code, actor, action, reason, previous, current }) {
  await tx.run(`INSERT INTO workspace_country_events(id,code,actor,action,reason,previous,current,created_at)
    VALUES (?,?,?,?,?,?,?,?)`, [id(), code, actor, action, reason, previous ? JSON.stringify(previous) : null, JSON.stringify(current), now()]);
  await audit(tx, actor, 'country.' + action, code);
}

async function requiredCountry(db, code) {
  const result = await getCountry(db, code);
  if (!result) fail(404, 'Country not found.');
  return result;
}

function checkedRevision(input, current) {
  if (!Number.isSafeInteger(input) || input < 1) fail(400, 'A valid country revision is required.');
  if (input !== current.revision) fail(409, 'Country data changed. Refresh the record before saving.');
}

async function renderUpload(input) {
  try {
    const image = sharp(input, { limitInputPixels: 16_000_000, failOn: 'error' });
    const attributes = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(attributes.format) || (attributes.pages ?? 1) > 1)
      fail(400, 'Use a single PNG, JPEG or WebP flag image.');
    return await image.rotate().resize({ width: 640, height: 480, fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
  } catch (error) {
    if (error.statusCode) throw error;
    fail(400, 'Could not read this image. Use a PNG, JPEG or WebP file.');
  }
}

function uploadedBytes(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(uploadLimit / 3) * 4 || value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
    fail(400, 'Choose a PNG, JPEG or WebP file up to 3 MB.');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > uploadLimit) fail(400, 'Choose a file up to 3 MB.');
  return bytes;
}

const libraryImages = `FROM catalog_media m JOIN catalog_gallery_images g ON g.media_id=m.id
  JOIN catalog_products p ON p.sku=m.sku WHERE m.kind='image' AND g.active=1 AND p.status='approved'`;

async function reusableImage(db, mediaId, development) {
  return db.get('SELECT m.id ' + libraryImages + ' AND m.id=?' + (development ? '' : ' AND p.sample=0'), [mediaId]);
}

async function flagAsset(db, storage, body, development) {
  if (body.mode === 'restore') return null;
  if (body.mode === 'upload') {
    return { bytes: await renderUpload(uploadedBytes(body.data)), source: 'upload', mediaId: null };
  }
  if (body.mode === 'library') {
    const mediaId = field(body.mediaId, 'media image ID', 80);
    if (!/^[a-z0-9-]+$/i.test(mediaId) || !(await reusableImage(db, mediaId, development)))
      fail(404, 'Choose an approved Media Library image.');
    if (!storage?.get) fail(503, 'Media storage is unavailable. Try an upload or retry later.');
    let input;
    try { input = await storage.get(mediaObjectKey(mediaId, 'image')); }
    catch { fail(409, 'The selected image could not be read. Choose another image or retry.'); }
    if (input.length > 16 * 1024 * 1024) fail(400, 'Choose a smaller image.');
    return { bytes: await renderUpload(input), source: 'library', mediaId };
  }
  fail(400, 'Choose how to update the flag.');
}

export default async function countryRoutes(app, { storage } = {}) {
  const { db, settings } = app;
  const read = { preHandler: app.requireStaff() };
  const edit = { preHandler: app.requireStaff('catalogue') };
  app.get('/admin/countries', read, ({ query }) => listCountries(db, query));
  app.get('/admin/countries/flag-library', edit, async ({ query }) => {
    const q = optional(query.q, 'image search', 120);
    const offset = bounds(query.offset, 0, 'page offset', 0, 100000);
    const limit = 12;
    const parameters = q ? [like(q), like(q), like(q)] : [];
    const rows = await db.all(`SELECT m.id,m.filename,p.name,p.sku ${libraryImages}
      ${settings.development ? '' : 'AND p.sample=0'}
      ${q ? "AND (LOWER(m.filename) LIKE ? ESCAPE '!' OR LOWER(p.name) LIKE ? ESCAPE '!' OR LOWER(p.sku) LIKE ? ESCAPE '!')" : ''}
      ORDER BY m.created_at DESC,m.id LIMIT ? OFFSET ?`, [...parameters, limit + 1, offset]);
    return { items: rows.slice(0, limit).map((row) => ({ ...row, thumbnail: `/api/v1/admin/media/${row.id}/content?size=thumb` })),
      nextOffset: rows.length > limit ? offset + limit : null };
  });
  app.get('/admin/countries/:code', read, ({ params }) => requiredCountry(db, params.code));
  app.get('/admin/countries/:code/history', read, async ({ params, query }) => {
    const country = await requiredCountry(db, params.code);
    const limit = bounds(query.limit, 30, 'history page size', 1, 75);
    const offset = bounds(query.offset, 0, 'history offset', 0, 100000);
    const rows = await db.all(`SELECT e.*,COALESCE(u.name,'Former staff member') AS actor_name FROM workspace_country_events e
      LEFT JOIN app_users u ON u.id=e.actor AND u.realm='staff' WHERE e.code=? ORDER BY e.created_at DESC,e.id DESC LIMIT ? OFFSET ?`,
    [country.code, limit + 1, offset]);
    return { items: rows.slice(0, limit).map((row) => ({ id: row.id, actor: row.actor_name, action: row.action, reason: row.reason,
      previous: row.previous ? JSON.parse(row.previous) : null, current: JSON.parse(row.current), createdAt: row.created_at })),
    nextOffset: rows.length > limit ? offset + limit : null };
  });
  app.post('/admin/countries', { ...edit, bodyLimit: 32 * 1024 }, async (req, reply) => {
    const body = req.body ?? {};
    const code = safeCode(body.code);
    if (!codePattern.test(code)) fail(400, 'Enter a two-letter country code.');
    const record = metadata({ ...body, code });
    const result = await db.transaction(async (tx) => {
      const inserted = await tx.run(`INSERT INTO workspace_countries(code,alpha3,numeric_code,name,slug,region,subregion,timezones,currencies,tlds,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING`, [code, ...metadataValues(record), now()]);
      if (!inserted.changes) fail(409, 'This country code already exists.');
      const current = await requiredCountry(tx, code);
      await recordChange(tx, { code, actor: req.staff.id, action: 'created', reason: optional(body.reason, 'change reason', 400), current });
      return current;
    });
    return reply.code(201).send(result);
  });
  app.patch('/admin/countries/:code', { ...edit, bodyLimit: 32 * 1024 }, async (req) => db.transaction(async (tx) => {
    const body = req.body ?? {};
    const previous = await requiredCountry(tx, req.params.code);
    checkedRevision(body.revision, previous);
    if (body.code !== undefined && safeCode(body.code) !== previous.code) fail(400, 'The country code cannot change.');
    const fields = metadata(body, previous);
    const values = metadataValues(fields);
    const previousValues = metadataValues(previous);
    if (values.every((value, index) => value === previousValues[index])) return previous;
    const result = await tx.run(`UPDATE workspace_countries SET alpha3=?,numeric_code=?,name=?,slug=?,region=?,subregion=?,timezones=?,currencies=?,tlds=?,
      revision=revision+1,updated_at=? WHERE code=? AND revision=?`, [...values, now(), previous.code, previous.revision]);
    if (!result.changes) fail(409, 'Country data changed. Refresh the record before saving.');
    const current = await requiredCountry(tx, previous.code);
    await recordChange(tx, { code: previous.code, actor: req.staff.id, action: 'updated', reason: optional(body.reason, 'change reason', 400), previous, current });
    return current;
  }));
  app.put('/admin/countries/:code/flag', { ...edit, bodyLimit: Math.ceil(uploadLimit / 3) * 4 + 16384,
    config: { rateLimit: { max: 25, timeWindow: '10 minutes' } } }, async (req) => {
    const body = req.body ?? {};
    const existing = await requiredCountry(db, req.params.code);
    checkedRevision(body.revision, existing);
    const replacement = await flagAsset(db, storage, body, settings.development);
    return db.transaction(async (tx) => {
      const previous = await requiredCountry(tx, req.params.code);
      checkedRevision(body.revision, previous);
      if (!replacement && !previous.hasBundledFlag) fail(409, 'There is no bundled flag for this country.');
      if (!replacement && previous.flagSource === 'bundled') return previous;
      if (replacement?.mediaId && !(await reusableImage(tx, replacement.mediaId, settings.development)))
        fail(409, 'The selected image is no longer available.');
      const changed = await tx.run('UPDATE workspace_countries SET revision=revision+1,updated_at=? WHERE code=? AND revision=?',
        [now(), previous.code, previous.revision]);
      if (!changed.changes) fail(409, 'Country data changed. Refresh the record before saving.');
      if (replacement) {
        await tx.run(`INSERT INTO workspace_country_flag_overrides(code,hash,data,source,media_id) VALUES (?,?,?,?,?)
          ON CONFLICT(code) DO UPDATE SET hash=excluded.hash,data=excluded.data,source=excluded.source,media_id=excluded.media_id`,
        [previous.code, countryFlagHash(replacement.bytes), replacement.bytes.toString('base64'), replacement.source, replacement.mediaId]);
      } else await tx.run('DELETE FROM workspace_country_flag_overrides WHERE code=?', [previous.code]);
      const current = await requiredCountry(tx, previous.code);
      await recordChange(tx, { code: previous.code, actor: req.staff.id, action: replacement ? 'flag_replaced' : 'flag_restored',
        reason: optional(body.reason, 'change reason', 400), previous, current });
      return current;
    });
  });
  app.get('/countries/:code/flag', { config: { rateLimit: false } }, async (req, reply) => {
    const code = safeCode(req.params.code);
    const record = codePattern.test(code) ? await db.get(`SELECT COALESCE(o.hash,f.hash) AS hash,
      COALESCE(o.data,f.data) AS data ${countryJoins} WHERE c.code=?`, [code]) : null;
    if (!record?.data) fail(404, 'Flag not found.');
    const tag = '"' + record.hash + '"';
    reply.header('ETag', tag).header('X-Content-Type-Options', 'nosniff').header('Cache-Control',
      req.query.v === record.hash.slice(0, 20) ? 'public, max-age=86400, immutable' : 'public, no-cache');
    if (req.headers['if-none-match']?.split(',').some((value) => value.trim().replace(/^W\//, '') === tag)) return reply.code(304).send();
    return reply.type('image/webp').send(Buffer.from(record.data, 'base64'));
  });
}
