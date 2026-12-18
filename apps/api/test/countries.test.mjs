import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { buildApp } from '../src/app.mjs';
import { loadCountryReference } from '../src/countries.mjs';
import { mediaObjectKey } from '../src/catalogue/media.mjs';
import { digest, now } from '../src/util.mjs';

async function fixture(t) {
  const objects = new Map();
  const mediaStorage = { get: async (key) => {
    if (!objects.has(key)) throw Error('Missing image fixture.');
    return objects.get(key);
  } };
  const app = await buildApp({ sqlitePath: ':memory:', databaseUrl: '', development: true, seed: false, mediaStorage });
  t.after(() => app.close());
  for (const [id, role] of [['author', 'catalogue'], ['reader', 'warehouse']]) {
    await app.db.run(`INSERT INTO app_users(id,realm,email,name,password_hash,role,verified,created_at)
      VALUES (?,'staff',?,?,?, ?,1,?)`, [id, id + '@example.test', 'Country ' + id, 'unused', role, now()]);
    await app.db.run('INSERT INTO sessions(hash,user_id,expires_at) VALUES (?,?,?)', [digest(id + '-session'), id, '2999-01-01T00:00:00.000Z']);
  }
  const call = (actor, method, path, payload, headers = {}) => app.inject({ method, url: '/api/v1' + path, payload,
    headers: actor ? { ...headers, cookie: 'sm_staff=' + actor + '-session' } : headers });
  return { app, call, objects };
}

const resource = '/admin/countries';
const countryPath = (code) => resource + '/' + code;

function ok(response, code = 200) {
  assert.equal(response.statusCode, code, response.body);
  return response.json();
}

test('country startup seeds the reference and staff can create and update with a revision fence', async (t) => {
  const { call } = await fixture(t);
  assert.equal((await call(null, 'GET', resource)).statusCode, 401);
  const directory = ok(await call('reader', 'GET', resource + '?limit=250'));
  assert.equal(directory.total, 249);
  assert.equal(new Set(directory.items.map((country) => country.code)).size, 249);
  assert.ok(directory.items.every((country) => !country.flagUrl));
  assert.equal(ok(await call('author', 'GET', resource + '?q=GBR&region=Europe')).items[0].code, 'GB');
  assert.equal(ok(await call('author', 'GET', resource + '?q=%25')).total, 0);
  const country = ok(await call('reader', 'GET', countryPath('gb')));
  assert.equal(country.name, 'United Kingdom');
  assert.deepEqual(country.currencies.map((currency) => currency.code), ['GBP']);
  assert.equal((await call('reader', 'PATCH', countryPath('GB'), { revision: 1, name: 'Denied edit' })).statusCode, 403);
  assert.equal((await call('author', 'PATCH', countryPath('GB'), { revision: 1, timezones: ['Europe/Unknown'] })).statusCode, 400);
  const saved = ok(await call('author', 'PATCH', countryPath('GB'), { revision: 1, name: 'United Kingdom Updated', reason: 'Fixture review' }));
  assert.equal(saved.revision, 2);
  assert.equal(saved.name, 'United Kingdom Updated');
  assert.equal((await call('author', 'PATCH', countryPath('GB'), { revision: 1, name: 'Stale edit' })).statusCode, 409);

  const added = ok(await call('author', 'POST', resource, { code: 'zz', name: 'Example Territory', region: 'Example region' }), 201);
  assert.equal(added.code, 'ZZ');
  assert.equal(added.slug, 'example-territory');
  assert.equal((await call('author', 'POST', resource, { code: 'ZZ', name: 'Duplicated territory' })).statusCode, 409);
  const history = ok(await call('reader', 'GET', countryPath('GB') + '/history'));
  assert.equal(history.items[0].previous.name, 'United Kingdom');
  assert.equal(history.items[0].current.name, 'United Kingdom Updated');
  assert.equal(history.items[0].actor, 'Country author');
  assert.equal(history.items[0].reason, 'Fixture review');
});

test('explicit flag installation is complete and reruns preserve metadata and image overrides', async (t) => {
  const { app, call } = await fixture(t);
  const initial = await loadCountryReference(app.db);
  assert.equal(initial.changedFlags, 249);
  const bundled = ok(await call('author', 'GET', countryPath('GB')));
  const bundledBytes = await app.inject({ url: bundled.flagUrl });
  assert.equal(bundledBytes.headers['content-type'], 'image/webp');
  assert.equal((await sharp(bundledBytes.rawPayload).metadata()).format, 'webp');
  assert.equal((await app.inject({ url: bundled.flagUrl, headers: { 'if-none-match': bundledBytes.headers.etag } })).statusCode, 304);
  await call('author', 'PATCH', countryPath('GB'), { revision: 1, name: 'United Kingdom Updated' });
  assert.equal((await call('author', 'PUT', countryPath('GB') + '/flag', { mode: 'upload', revision: 2,
    data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64') })).statusCode, 400);
  const image = await sharp({ create: { width: 20, height: 14, channels: 3, background: 'white' } }).png().toBuffer();
  const replacement = ok(await call('author', 'PUT', countryPath('GB') + '/flag', { mode: 'upload', revision: 2, data: image.toString('base64') }));
  assert.equal(replacement.flagSource, 'upload');
  assert.notEqual(replacement.flagUrl, bundled.flagUrl);
  const again = await loadCountryReference(app.db);
  assert.equal(again.insertedCountries, 0);
  assert.equal(again.changedFlags, 0);
  const after = ok(await call('author', 'GET', countryPath('GB')));
  assert.equal(after.name, 'United Kingdom Updated');
  assert.equal(after.flagUrl, replacement.flagUrl);
  const restored = ok(await call('author', 'PUT', countryPath('GB') + '/flag', { mode: 'restore', revision: 3 }));
  assert.equal(restored.flagSource, 'bundled');
  assert.equal(restored.flagUrl, bundled.flagUrl);
  assert.equal((await app.inject({ url: restored.flagUrl })).headers.etag, bundledBytes.headers.etag);
});

test('only approved active library images can be copied and the saved flag has its own lifetime', async (t) => {
  const { app, call, objects } = await fixture(t);
  const image = await sharp({ create: { width: 30, height: 22, channels: 3, background: 'black' } }).webp().toBuffer();
  for (const status of ['approved', 'draft']) {
    await app.db.run(`INSERT INTO catalog_products(sku,slug,name,department,pack,price_pence,status,created_at,updated_at)
      VALUES (?,?,?,'Human','Item',100,?,?,?)`, [status, status, 'Fixture ' + status, status, now(), now()]);
    await app.db.run(`INSERT INTO catalog_media(id,sku,kind,filename,mime,bytes,actor,created_at)
      VALUES (?,?,'image',?,'image/webp',?,'author',?)`, [status, status, status + '.webp', image.length, now()]);
    await app.db.run('INSERT INTO catalog_gallery_images(media_id) VALUES (?)', [status]);
    objects.set(mediaObjectKey(status, 'image'), image);
  }
  const library = ok(await call('author', 'GET', resource + '/flag-library'));
  assert.deepEqual(library.items.map((row) => row.id), ['approved']);
  assert.equal((await call('author', 'PUT', countryPath('GB') + '/flag', { mode: 'library', revision: 1, mediaId: 'draft' })).statusCode, 404);
  const chosen = ok(await call('author', 'PUT', countryPath('GB') + '/flag', { mode: 'library', revision: 1, mediaId: 'approved' }));
  assert.equal(chosen.flagSource, 'library');
  await app.db.run("UPDATE catalog_gallery_images SET active=0 WHERE media_id='approved'");
  objects.clear();
  const response = await app.inject({ url: chosen.flagUrl });
  assert.equal(response.statusCode, 200);
  assert.equal((await sharp(response.rawPayload).metadata()).format, 'webp');
});
