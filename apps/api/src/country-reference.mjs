import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { now } from './util.mjs';

const assets = new URL('../assets/countries/', import.meta.url);
const expectedCount = 249;
const snapshotHash = '014f2df7f4769a3802aa449c0e7e986b4e05952f6e4f26db709d75beae63e373';
export const countryFlagHash = (bytes) => createHash('sha256').update(bytes).digest('hex');

let snapshotPromise;
function readSnapshot() {
  snapshotPromise ??= readFile(new URL('countries.json', assets)).then((bytes) => {
    if (countryFlagHash(bytes) !== snapshotHash) throw Error('Country snapshot checksum mismatch.');
    const snapshot = JSON.parse(bytes);
    if (snapshot.countries.length !== expectedCount || new Set(snapshot.countries.map(({ code }) => code)).size !== expectedCount)
      throw Error('Country metadata snapshot is incomplete.');
    return snapshot;
  }).catch((error) => { snapshotPromise = undefined; throw error; });
  return snapshotPromise;
}

export async function initCountries(db) {
  const snapshot = await readSnapshot();
  return db.transaction(async (tx) => {
    await tx.run(`CREATE TABLE IF NOT EXISTS workspace_countries (
      code TEXT PRIMARY KEY, alpha3 TEXT NOT NULL, numeric_code TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL,
      region TEXT, subregion TEXT, timezones TEXT NOT NULL, currencies TEXT NOT NULL, tlds TEXT NOT NULL,
      reference_version TEXT, revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS workspace_country_reference_flags (
      code TEXT PRIMARY KEY REFERENCES workspace_countries(code), source_hash TEXT NOT NULL,
      hash TEXT NOT NULL, data TEXT NOT NULL, source_url TEXT NOT NULL)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS workspace_country_flag_overrides (
      code TEXT PRIMARY KEY REFERENCES workspace_countries(code), hash TEXT NOT NULL, data TEXT NOT NULL,
      source TEXT NOT NULL, media_id TEXT)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS workspace_country_events (
      id TEXT PRIMARY KEY, code TEXT NOT NULL REFERENCES workspace_countries(code), actor TEXT NOT NULL,
      action TEXT NOT NULL, reason TEXT NOT NULL, previous TEXT, current TEXT, created_at TEXT NOT NULL)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS workspace_country_reference_state (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), version TEXT NOT NULL, snapshot_date TEXT NOT NULL, imported_at TEXT NOT NULL)`);
    await tx.run('CREATE INDEX IF NOT EXISTS workspace_country_events_code ON workspace_country_events(code,created_at,id)');
    if ((await tx.get('SELECT version FROM workspace_country_reference_state WHERE singleton=1'))?.version === snapshot.version) return 0;
    const importedAt = now();
    let added = 0;
    for (let start = 0; start < snapshot.countries.length; start += 50) {
      const batch = snapshot.countries.slice(start, start + 50);
      const values = batch.flatMap((country) => [country.code, country.alpha3, country.numeric_code, country.name,
        country.slug, country.region, country.subregion, JSON.stringify(country.timezones), JSON.stringify(country.currencies),
        JSON.stringify(country.tlds), snapshot.version, importedAt]);
      const result = await tx.run(`INSERT INTO workspace_countries
        (code,alpha3,numeric_code,name,slug,region,subregion,timezones,currencies,tlds,reference_version,updated_at)
        VALUES ${batch.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?)').join(',')} ON CONFLICT(code) DO NOTHING`, values);
      added += result.changes;
    }
    await tx.run(`INSERT INTO workspace_country_reference_state(singleton,version,snapshot_date,imported_at) VALUES (1,?,?,?)
      ON CONFLICT(singleton) DO UPDATE SET version=excluded.version,snapshot_date=excluded.snapshot_date,imported_at=excluded.imported_at
      WHERE workspace_country_reference_state.version<>excluded.version`, [snapshot.version, snapshot.as_of, importedAt]);
    return added;
  });
}

async function prepareReference() {
  const [snapshot, manifestBytes] = await Promise.all([
    readSnapshot(), readFile(new URL('flags-manifest.json', assets)),
  ]);
  const manifest = JSON.parse(manifestBytes);
  const keys = new Set(snapshot.countries.map(({ code }) => code));
  const flags = new Set(manifest.flags.map(({ code }) => code));
  if (keys.size !== expectedCount || snapshot.countries.length !== expectedCount || flags.size !== expectedCount ||
    manifest.flags.length !== expectedCount || manifest.version !== 'flag-icons-7.5.0') throw Error('Country reference is incomplete.');

  const prepared = [];
  async function prepareFlag(asset) {
    const stem = asset.code.toLowerCase();
    if (!/^[A-Z]{2}$/.test(asset.code) || !keys.has(asset.code) || asset.file !== `${stem}.svg` || asset.license !== 'MIT' ||
      asset.source_url !== `https://raw.githubusercontent.com/lipis/flag-icons/v7.5.0/flags/4x3/${stem}.svg`)
      throw Error('Country flag provenance is invalid.');
    const input = await readFile(new URL('flags/' + asset.file, assets));
    if (countryFlagHash(input) !== asset.sha256) throw Error('Country flag checksum mismatch: ' + asset.code);
    const svg = input.toString('utf8');
    if (input.length > 512_000 || !/<svg[\s>]/i.test(svg) || /<!DOCTYPE|<!ENTITY|<script|<foreignObject|<image|@import|\son\w+\s*=|(?:href|src)\s*=\s*["'](?!#)|url\(\s*["']?(?!#)/i.test(svg))
      throw Error('Unsupported country flag asset: ' + asset.code);
    const bytes = await sharp(input, { limitInputPixels: 16_000_000 }).resize({ width: 480, height: 360, fit: 'inside' })
      .webp({ quality: 90 }).toBuffer();
    return { ...asset, hash: countryFlagHash(bytes), data: bytes.toString('base64') };
  }
  for (let offset = 0; offset < manifest.flags.length; offset += 8) {
    prepared.push(...await Promise.all(manifest.flags.slice(offset, offset + 8).map(prepareFlag)));
  }
  return { snapshot, prepared };
}

export async function loadCountryReference(db) {
  const { snapshot, prepared } = await prepareReference();
  const insertedCountries = await initCountries(db);
  return db.transaction(async (tx) => {
    let changedFlags = 0;
    for (let start = 0; start < prepared.length; start += 25) {
      const batch = prepared.slice(start, start + 25);
      const result = await tx.run(`INSERT INTO workspace_country_reference_flags(code,source_hash,hash,data,source_url)
        VALUES ${batch.map(() => '(?,?,?,?,?)').join(',')}
        ON CONFLICT(code) DO UPDATE SET source_hash=excluded.source_hash,hash=excluded.hash,data=excluded.data,source_url=excluded.source_url
        WHERE workspace_country_reference_flags.hash<>excluded.hash OR workspace_country_reference_flags.source_hash<>excluded.source_hash`,
      batch.flatMap((asset) => [asset.code, asset.sha256, asset.hash, asset.data, asset.source_url]));
      changedFlags += result.changes;
    }
    return { version: snapshot.version, snapshotDate: snapshot.as_of, insertedCountries, changedFlags, countryCount: expectedCount };
  });
}
