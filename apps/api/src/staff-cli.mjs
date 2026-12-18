import { configuration } from './config.mjs';
import { openDatabase } from '../../../packages/database/connection.mjs';
import { initialiseSchema } from './schema.mjs';
import { setupLocalStaff } from './bootstrap.mjs';

const settings = configuration();
if (!settings.development) throw Error('This command provisions development staff only.');
const db = await openDatabase(settings);
try {
  await initialiseSchema(db);
  await setupLocalStaff(db, settings);
  console.log('Development staff details: ' + settings.staffFile);
} finally {
  await db.close();
}
