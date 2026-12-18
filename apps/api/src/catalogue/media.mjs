import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multipart from '@fastify/multipart';
import { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { productImageFilename, sourceId } from '../../../../packages/contracts/media-project.mjs';
import { fail, getProduct, imageDisplayInfo, integer, publicDocumentAllowed, publicMediaUrl, string } from './products.mjs';
import { prepareImage, readImageUpload } from './image-upload.mjs';

const defaultRoot = fileURLToPath(new URL('../../../../.local/media/', import.meta.url));
const maxBytes = 4 * 1024 * 1024;
const localAdapter = (root) => ({
  async put(key, data) {
    const file = path.join(root, key);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, data, { flag: 'wx', mode: 0o600 });
  },
  get: (key) => readFile(path.join(root, key)),
  check: (key) => access(path.join(root, key), constants.R_OK),
  remove: (key) => unlink(path.join(root, key)),
});
export function createMediaStorage(env = process.env, { development = false } = {}) {
  const driver = env.SM_MEDIA_DRIVER || (!development && env.SM_R2_BUCKET ? 'r2' : 'local');
  if (driver === 'local') return localAdapter(env.SM_MEDIA_DIR || defaultRoot);
  if (driver !== 'r2') throw Error('SM_MEDIA_DRIVER must be local or r2');
  const {
    SM_R2_BUCKET: Bucket,
    SM_R2_ENDPOINT: endpoint,
    SM_R2_ACCESS_KEY_ID: accessKeyId,
    SM_R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = env;
  if (!Bucket || !endpoint || !accessKeyId || !secretAccessKey)
    throw Error('R2 storage requires bucket, endpoint, access key ID and secret');
  const s3 = new S3Client({
    region: 'auto',
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  return {
    put: (key, buffer, type) =>
      s3.send(new PutObjectCommand({ Bucket, Key: key, Body: buffer, ContentType: type, IfNoneMatch: '*' })),
    async get(key) {
      const result = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
      return Buffer.from(await result.Body.transformToByteArray());
    },
    check: (key) => s3.send(new HeadObjectCommand({ Bucket, Key: key }), { abortSignal: AbortSignal.timeout(4000) }),
    remove: (key) => s3.send(new DeleteObjectCommand({ Bucket, Key: key })),
  };
}
export function mediaObjectKey(id, kind, size = 'master') {
  const suffix = size === true || size === 245 || size === 'thumb' ? '-thumb' : size && size !== 'master' ? '-' + size : '';
  return kind === 'image'
    ? 'images/' + id + suffix + '.webp'
    : (kind === 'document' ? 'documents/' : 'evidence/') + id + '.pdf';
}
export const imageSourceKey = (id, source) => 'image-sources/' + id + '/' + source;

const mediaSelect = `SELECT m.*,p.name AS product_name,p.slug AS product_slug,p.image,p.status,p.territories,p.sample,p.version,
  a.formats AS image_formats,
  CASE WHEN m.kind='image' THEN (g.active IS NULL OR g.active=0)
       ELSE EXISTS(SELECT 1 FROM catalog_withdrawn_documents w WHERE w.media_id=m.id) END AS withdrawn
  FROM catalog_media m JOIN catalog_products p ON p.sku=m.sku LEFT JOIN catalog_gallery_images g ON g.media_id=m.id
  LEFT JOIN catalog_image_assets a ON a.media_id=m.id`;
const activeMedia = "((m.kind='image' AND g.active=1) OR (m.kind<>'image' AND NOT EXISTS (SELECT 1 FROM catalog_withdrawn_documents w WHERE w.media_id=m.id)))";
async function legacyImageSequence(db, sku) {
  const suffix = productImageFilename('', sku, 1).slice('product'.length, -'01.webp'.length).toLowerCase();
  const rows = await db.all("SELECT filename FROM catalog_media WHERE sku=? AND kind='image'", [sku]);
  return rows.reduce((greatest, { filename }) => {
    const match = /^(.*)-(\d{2,9})\.webp$/i.exec(filename);
    return match && (match[1].toLowerCase() + '-').endsWith(suffix) ? Math.max(greatest, Number(match[2])) : greatest;
  }, 0);
}
async function nextImageSequence(db, sku) {
  const row = await db.get('SELECT last_used FROM catalog_image_sequences WHERE sku=?', [sku]);
  return 1 + Number(row?.last_used ?? await legacyImageSequence(db, sku));
}
async function allocateImageSequence(tx, sku) {
  if (!(await tx.get('SELECT last_used FROM catalog_image_sequences WHERE sku=?', [sku]))) {
    await tx.run('INSERT INTO catalog_image_sequences(sku,last_used) VALUES (?,?) ON CONFLICT(sku) DO NOTHING', [
      sku, await legacyImageSequence(tx, sku),
    ]);
  }
  const row = await tx.get('UPDATE catalog_image_sequences SET last_used=last_used+1 WHERE sku=? RETURNING last_used', [sku]);
  return Number(row.last_used);
}
const searchPattern = search => '%' + search.replace(/[!%_]/g,'!$&') + '%';
function project(row) {
  const url = '/api/v1/admin/media/' + row.id + '/content';
  return {
    id: row.id,
    sku: row.sku,
    productName: row.product_name,
    kind: row.kind,
    filename: row.filename,
    mime: row.mime,
    bytes: row.bytes,
    createdAt: row.created_at,
    url,
    primary: row.kind === 'image' && row.image === publicMediaUrl(row.id) && !row.withdrawn,
    withdrawn: Boolean(row.withdrawn),
    thumbUrl: row.kind === 'image' ? url + '?size=thumb' : null,
    ...imageDisplayInfo(row.image_formats, size => size === 'master' ? url : url + '?size=' + size),
  };
}
function decode(input) {
  if (
    typeof input !== 'string' ||
    input.length > Math.ceil(maxBytes / 3) * 4 ||
    !input.length ||
    input.length % 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(input)
  )
    fail(400, 'Invalid base64 or file exceeds 4 MiB');
  const data = Buffer.from(input, 'base64');
  if (!data.length || data.length > maxBytes) fail(400, 'File must be between 1 byte and 4 MiB');
  return data;
}
function preparePdf(data) {
  if (!data.subarray(0, 5).equals(Buffer.from('%PDF-'))) fail(400, 'Upload a PDF document');
  return { body: data, mime: 'application/pdf' };
}
async function mediaById(db, id) {
  return db.get(mediaSelect + ' WHERE m.id=?', [id]);
}

function checkVersion(version, product) {
  if (version !== undefined && version !== product.version)
    fail(409, 'Product changed. Reload it before editing its files.');
}

async function markDraft(tx, product, image, reason, actor, now) {
  const changed = await tx.run(
    `UPDATE catalog_products SET image=?, status='draft',feed_approved=0,version=version+1,updated_at=?
    WHERE sku=? AND version=?`,
    [image, now, product.sku, product.version],
  );
  if (!changed.changes) fail(409, 'Product changed. Reload it before editing its files.');
  await tx.run(
    'INSERT INTO catalog_reviews(id,sku,status,reason,evidence_ref,actor,created_at) VALUES(?,?,?,?,?,?,?)',
    [randomUUID(), product.sku, 'draft', reason, product.evidenceRef, actor, now],
  );
  return product.version + 1;
}

async function replayUpload(db, actor, key, fingerprint) {
  if (!key) return null;
  const previous = await db.get('SELECT * FROM catalog_media_requests WHERE actor=? AND request_key=?', [
    actor,
    key,
  ]);
  if (!previous) return null;
  if (previous.fingerprint !== fingerprint) fail(409, 'Upload key already belongs to a different file.');
  const item = await mediaById(db, previous.media_id);
  return { ...project(item), productVersion: previous.product_version,
    ...(item.kind === 'image' && { nextImageSequence: await nextImageSequence(db, item.sku) }) };
}

export async function registerMedia(app, storage, roles, development, markets = false) {
  await app.register(multipart);
  const staffOnly = { preHandler: roles.catalogue };
  app.get('/admin/media/folders', staffOnly, async ({ query }) => {
    const limit = integer(Number(query.limit ?? 24),'page size',1,60);
    const offset = integer(Number(query.offset ?? 0),'page offset',0,10000000);
    const search = string(query.q ?? '', 'search', 120, false).toLowerCase();
    const match = search ? "AND (LOWER(p.name) LIKE ? ESCAPE '!' OR LOWER(p.sku) LIKE ? ESCAPE '!')" : '';
    const rows = await app.db.all(`SELECT p.sku,p.name,(SELECT COUNT(*) FROM catalog_media m
      LEFT JOIN catalog_gallery_images g ON g.media_id=m.id WHERE m.sku=p.sku AND ${activeMedia}) AS file_count
      FROM catalog_products p WHERE EXISTS (SELECT 1 FROM catalog_media m WHERE m.sku=p.sku) ${match}
      ORDER BY LOWER(p.name),p.sku LIMIT ? OFFSET ?`,
    [...(search ? [searchPattern(search), searchPattern(search)] : []), limit+1, offset]);
    return { items: rows.slice(0,limit).map(row => ({sku:row.sku,name:row.name,fileCount:Number(row.file_count)})),
      hasMore: rows.length>limit };
  });
  app.get('/admin/media/library', staffOnly, async ({ query }) => {
    const limit = integer(Number(query.limit ?? 32),'page size',1,60);
    const kind = query.kind ?? 'image';
    if (!['image','document','evidence','all'].includes(kind)) fail(400,'Unknown file type');
    const search = string(query.q ?? '', 'search', 120, false).toLowerCase();
    const sort = query.sort ?? 'newest';
    if (!['newest','oldest'].includes(sort)) fail(400,'Unknown file sort');
    const direction = sort === 'oldest' ? 'ASC' : 'DESC';
    const compare = sort === 'oldest' ? '>' : '<';
    const predicates = [activeMedia];
    const parameters = [];
    if (kind !== 'all') {
      predicates.push('m.kind=?');
      parameters.push(kind);
    }
    if (query.sku) {
      predicates.push('m.sku=?');
      parameters.push(string(query.sku,'SKU',80).toUpperCase());
    }
    if (search) {
      const pattern = searchPattern(search);
      predicates.push("(LOWER(m.filename) LIKE ? ESCAPE '!' OR LOWER(m.sku) LIKE ? ESCAPE '!' OR LOWER(p.name) LIKE ? ESCAPE '!')");
      parameters.push(pattern,pattern,pattern);
    }
    if (query.cursor) {
      let cursor;
      try {
        const encoded=string(query.cursor,'cursor',300);
        cursor=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));
      } catch { fail(400,'Invalid media cursor'); }
      if (!Array.isArray(cursor) || cursor.length!==2 || typeof cursor[0]!=='string' || typeof cursor[1]!=='string'
        || !/^[-:.0-9TZ]{20,30}$/.test(cursor[0]) || !/^[a-z0-9-]{1,80}$/i.test(cursor[1])) fail(400,'Invalid media cursor');
      predicates.push(`(m.created_at${compare}? OR (m.created_at=? AND m.id${compare}?))`);
      parameters.push(cursor[0],cursor[0],cursor[1]);
    }
    const rows=await app.db.all(mediaSelect
      + ' WHERE ' + predicates.join(' AND ') + ` ORDER BY m.created_at ${direction},m.id ${direction} LIMIT ?`,[...parameters,limit+1]);
    const items=rows.slice(0,limit);
    const tail=items.at(-1);
    return {items:items.map(project),nextCursor:tail && rows.length>limit
      ? Buffer.from(JSON.stringify([tail.created_at,tail.id])).toString('base64url') : null};
  });
  app.get('/admin/media/:id', staffOnly, async ({ params }) => {
    const row=await mediaById(app.db,params.id);
    if (!row) fail(404,'Media not found');
    return {...project(row),productVersion:row.version,
      ...(row.kind === 'image' && { nextImageFilename: productImageFilename(row.product_slug,row.sku,await nextImageSequence(app.db,row.sku)) })};
  });
  app.get('/admin/media', staffOnly, async (req) => {
    const sku = req.query.sku;
    const rows = await app.db.all(
      mediaSelect +
        (sku ? ' WHERE m.sku=?' : '') +
        ' ORDER BY m.created_at DESC,m.id' +
        (sku ? '' : ' LIMIT 500'),
      sku ? [sku] : [],
    );
    return { items: rows.map(project), ...(sku && { nextImageSequence: await nextImageSequence(app.db,sku) }) };
  });
  app.post('/admin/media', { ...staffOnly, bodyLimit: 6 * 1024 * 1024 }, async (req, reply) => {
    const isImageForm = req.isMultipart();
    const body = isImageForm ? await readImageUpload(req) : req.body ?? {},
      kind = body.kind;
    if (!['image', 'evidence', 'document'].includes(kind))
      fail(400, 'Choose image, customer document or private evidence');
    const filename = string(body.filename, 'filename', 160);
    const sku = string(body.sku, 'SKU', 80);
    const actor = req.user.id;
    const key =
      req.headers['idempotency-key'] === undefined
        ? null
        : string(req.headers['idempotency-key'], 'upload key', 160);
    const bytes = isImageForm ? body.data : decode(body.data);
    const hash = key && createHash('sha256').update(JSON.stringify([sku, kind, filename])).update(bytes);
    if (hash && body.project && isImageForm) {
      hash.update(JSON.stringify(body.project));
      for (const [source, data] of [...body.sources].sort(([a], [b]) => a.localeCompare(b)))
        hash.update(JSON.stringify([source, createHash('sha256').update(data).digest('hex')]));
    }
    const fingerprint = hash && hash.digest('hex');
    const saved = await replayUpload(app.db, actor, key, fingerprint);
    if (saved) return saved;
    const original = await getProduct(app.db, sku, { staff: true, bySku: true });
    if (body.version !== undefined && original.version !== body.version) {
      const savedDuringCheck = await replayUpload(app.db, actor, key, fingerprint);
      if (savedDuringCheck) return savedDuringCheck;
      checkVersion(body.version, original);
    }
    const prepared = kind === 'image'
      ? await prepareImage(bytes, filename, isImageForm ? body.project : undefined, isImageForm ? body.sources : undefined)
      : preparePdf(bytes);
    const id = randomUUID(),
      now = new Date().toISOString(),
      stored = [];
    let committed = false;
    try {
      const originalKey = mediaObjectKey(id, kind);
      await storage.put(originalKey, prepared.body, prepared.mime);
      stored.push(originalKey);
      for (const variant of prepared.variants ?? []) {
        const key = mediaObjectKey(id, kind, variant.width);
        await storage.put(key, variant.body, prepared.mime);
        stored.push(key);
      }
      for (const [source, data] of prepared.sources ?? []) {
        const key = imageSourceKey(id, source);
        await storage.put(key, data, prepared.sourceTypes[source]);
        stored.push(key);
      }
      const result = await app.db.transaction(async (tx) => {
        const previous = await replayUpload(tx, actor, key, fingerprint);
        if (previous) return { created: false, item: previous };
        const product = await getProduct(tx, sku, { staff: true, bySku: true });
        checkVersion(body.version, product);
        const savedFilename = kind === 'image' ? productImageFilename(product.slug, sku, await allocateImageSequence(tx, sku)) : filename;
        await tx.run(
          'INSERT INTO catalog_media(id,sku,kind,filename,mime,bytes,actor,created_at) VALUES(?,?,?,?,?,?,?,?)',
          [id, sku, kind, savedFilename, prepared.mime, prepared.body.length, actor, now],
        );
        let version = product.version;
        if (kind === 'image') {
          await tx.run('INSERT INTO catalog_gallery_images(media_id) VALUES(?)', [id]);
          await tx.run('INSERT INTO catalog_image_assets(media_id,formats,editor_project,source_types) VALUES(?,?,?,?)',
            [id, JSON.stringify(prepared.formats), JSON.stringify(prepared.project), JSON.stringify(prepared.sourceTypes)]);
          const primary = product.image.startsWith('/api/v1/media/') ? product.image : publicMediaUrl(id);
          version = await markDraft(tx, product, primary, 'Product image uploaded', actor, now);
        } else if (kind === 'document') {
          version = await markDraft(tx, product, product.image, 'Customer document uploaded', actor, now);
        }
        if (key) {
          const recorded = await tx.run(
            `INSERT INTO catalog_media_requests(actor,request_key,fingerprint,media_id,product_version)
            VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING`,
            [actor, key, fingerprint, id, version],
          );
          if (!recorded.changes)
            fail(409, 'The upload is already being recorded. Retry with the same upload key.');
        }
        return { created: true, item: { ...project(await mediaById(tx, id)), productVersion: version,
          ...(kind === 'image' && { nextImageSequence: await nextImageSequence(tx, sku) }) } };
      });
      committed = result.created;
      return reply.code(result.created ? 201 : 200).send(result.item);
    } finally {
      // Overlapping retries write distinct object keys. Discard only the losing request's objects.
      if (
        !committed &&
        stored.length &&
        !(await app.db.get('SELECT id FROM catalog_media WHERE id=?', [id]).catch(() => true))
      ) {
        await Promise.allSettled(stored.map((k) => storage.remove(k)));
      }
    }
  });
  app.post('/admin/products/:sku/remove-fixture-image', staffOnly, async (req) =>
    app.db.transaction(async (tx) => {
      const version = req.body?.version;
      if (!Number.isSafeInteger(version) || version < 1) fail(400, 'Supply the product version.');
      const product = await getProduct(tx, req.params.sku, { staff: true, bySku: true });
      if (!product.sample) fail(409, 'This product has no built-in sample image.');
      if (!product.image && (version === product.version || version === product.version - 1)) {
        return { ok: true, productVersion: product.version };
      }
      checkVersion(version, product);
      if (!/^\/images\/catalogue\/[a-z0-9-]+\.webp$/.test(product.image)) {
        fail(409, 'This product has no built-in sample image.');
      }
      const productVersion = await markDraft(tx, product, '', 'Built-in product image removed', req.user.id, new Date().toISOString());
      return { ok: true, productVersion };
    }),
  );
  app.post('/admin/media/:id/primary', staffOnly, async (req) =>
    app.db.transaction(async (tx) => {
      const media = await mediaById(tx, req.params.id);
      if (!media || media.kind !== 'image' || media.withdrawn) fail(404, 'Active product image not found');
      const product = await getProduct(tx, media.sku, { staff: true, bySku: true });
      const image = publicMediaUrl(media.id);
      if (product.image === image) return { ok: true, productVersion: product.version };
      checkVersion(req.body?.version, product);
      const version = await markDraft(
        tx,
        product,
        image,
        'Primary product image changed',
        req.user.id,
        new Date().toISOString(),
      );
      return { ok: true, productVersion: version };
    }),
  );
  app.post('/admin/media/:id/withdraw', staffOnly, async (req) =>
    app.db.transaction(async (tx) => {
      const media = await mediaById(tx, req.params.id);
      if (!media || !['image', 'document'].includes(media.kind)) fail(404, 'Product file not found');
      const product = await getProduct(tx, media.sku, { staff: true, bySku: true });
      if (media.withdrawn) return { ok: true, productVersion: product.version };
      checkVersion(req.body?.version, product);
      const now = new Date().toISOString(),
        actor = req.user.id;
      let primary = product.image,
        description;
      if (media.kind === 'image') {
        const reason = string(req.body?.reason ?? '', 'removal reason', 400, false);
        await tx.run('UPDATE catalog_gallery_images SET active=0 WHERE media_id=?', [media.id]);
        if (primary === publicMediaUrl(media.id)) {
          const next = await tx.get(
            `SELECT m.id FROM catalog_gallery_images g JOIN catalog_media m ON m.id=g.media_id
          WHERE g.active=1 AND m.sku=? ORDER BY m.created_at,m.id LIMIT 1`,
            [product.sku],
          );
          primary = next ? publicMediaUrl(next.id) : '';
        }
        description = 'Product image removed' + (reason ? ': ' + reason : '');
      } else {
        const reason = string(req.body?.reason, 'withdrawal reason', 400);
        await tx.run(
          'INSERT INTO catalog_withdrawn_documents(media_id,reason,actor,created_at) VALUES(?,?,?,?)',
          [media.id, reason, actor, now],
        );
        description = 'Customer document withdrawn: ' + reason;
      }
      const version = await markDraft(tx, product, primary, description, actor, now);
      return { ok: true, productVersion: version };
    }),
  );
  async function content(req, reply, staff) {
    const row = await mediaById(app.db, req.params.id);
    if (!row) fail(404, 'Media not found');
    if (!staff) {
      const territory = req.query.territory ?? 'GB';
      if (
        (!markets && !['GB', 'NI'].includes(territory)) ||
        !JSON.parse(row.territories).includes(territory) ||
        row.status !== 'approved' ||
        (!development && row.sample) ||
        !['image', 'document'].includes(row.kind) ||
        row.withdrawn
      ) {
        fail(404, 'Media not found');
      }
      await getProduct(app.db,row.sku,{bySku:true,territory,includeSamples:development,markets});
      if (row.kind==='document') {
        const data=await app.db.get('SELECT manifest FROM catalog_product_data WHERE sku=?',[row.sku]);
        if (!publicDocumentAllowed(data?.manifest,row.id,territory)) fail(404,'Media not found');
      }
    }
    let size = 'master';
    if (row.kind === 'image' && req.query.size !== undefined) {
      const formats = row.image_formats ? JSON.parse(row.image_formats) : [];
      if (req.query.size === 'thumb') size = formats[0]?.size ?? 'thumb';
      else {
        const match = formats.find(format => String(format.size) === req.query.size);
        if (!match) fail(404, 'Image size not found');
        size = match.size;
      }
    }
    reply.type(row.mime).header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'no-store');
    if (row.kind === 'image' && !row.withdrawn) {
      const etag = '"' + row.id + '-' + (size === 245 ? 'thumb' : size) + '"';
      reply.header('ETag', etag).header('Cache-Control', staff ? 'private, no-cache' : 'public, no-cache');
      if (req.headers['if-none-match']?.split(',').some(value => value.trim().replace(/^W\//, '') === etag)) {
        return reply.code(304).send();
      }
    }
    const data = await storage.get(mediaObjectKey(row.id, row.kind, size));
    if (row.kind !== 'image')
      reply.header(
        'Content-Disposition',
        row.kind === 'evidence'
          ? 'attachment; filename="evidence.pdf"'
          : 'attachment; filename="product-information.pdf"',
      );
    return reply.send(data);
  }
  app.get('/admin/media/:id/content', staffOnly, (req, reply) => content(req, reply, true));
  app.get('/admin/media/:id/editor', staffOnly, async (req, reply) => {
    const row = await mediaById(app.db, req.params.id);
    if (!row || row.kind !== 'image' || row.withdrawn) fail(404, 'Active product image not found');
    reply.header('Cache-Control', 'no-store');
    const root = '/api/v1/admin/media/' + row.id;
    const edit = await app.db.get('SELECT editor_project,source_types FROM catalog_image_assets WHERE media_id=?', [row.id]);
    if (!edit) return { project: null, sources: [{ id: 'original', url: root + '/content' }] };
    return {
      project: JSON.parse(edit.editor_project),
      sources: Object.keys(JSON.parse(edit.source_types)).map(id => ({ id, url: root + '/editor-source/' + id })),
    };
  });
  app.get('/admin/media/:id/editor-source/:source', staffOnly, async (req, reply) => {
    const row = await mediaById(app.db, req.params.id);
    const source = req.params.source;
    if (!row || row.kind !== 'image' || row.withdrawn || !sourceId(source))
      fail(404, 'Editable source not found');
    const edit = await app.db.get('SELECT source_types FROM catalog_image_assets WHERE media_id=?', [row.id]);
    const types = edit ? JSON.parse(edit.source_types) : {};
    if (!Object.hasOwn(types, source)) fail(404, 'Editable source not found');
    reply.type(types[source]).header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    return reply.send(await storage.get(imageSourceKey(row.id, source)));
  });
  app.get('/media/:id', (req, reply) => content(req, reply, false));
}
