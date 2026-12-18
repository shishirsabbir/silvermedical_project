import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { bootstrapStaff } from './identity.mjs';
import { secret } from './util.mjs';

export async function setupLocalStaff(db, settings) {
  if (!settings.development) throw Error('Local staff setup requires the development profile.');
  const existing = await db.get("SELECT id FROM app_users WHERE realm='staff'");
  const file = settings.staffFile;
  let credentials;
  try {
    credentials = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (existing) return false;
  }
  if (!credentials || Object.hasOwn(credentials, 'key')) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + '.' + randomUUID() + '.tmp';
    const fresh = !credentials;
    credentials ??= {
      email: 'staff@silvermedical.test',
      name: 'Development administrator',
      password: secret(),
    };
    delete credentials.key;
    try {
      await writeFile(temp, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      if (fresh) {
        // Publish a complete credential file without overwriting another starter's password.
        try {
          await link(temp, file);
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          credentials = JSON.parse(await readFile(file, 'utf8'));
        }
      } else {
        await rename(temp, file);
      }
    } finally {
      await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  return existing ? false : bootstrapStaff(db, credentials);
}
