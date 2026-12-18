import { openDatabase } from '../../../packages/database/connection.mjs';
import { configuration } from './config.mjs';
import { loadCountryReference } from './country-reference.mjs';

const db = await openDatabase(configuration());
try {
  const result = await loadCountryReference(db);
  process.stdout.write(JSON.stringify(result) + '\n');
} finally {
  await db.close();
}
