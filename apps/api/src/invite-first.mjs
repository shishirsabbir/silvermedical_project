import { parseArgs } from 'node:util';
import { openDatabase } from '../../../packages/database/connection.mjs';
import { configuration } from './config.mjs';
import { inviteStaff } from './identity.mjs';
import { initialiseSchema } from './schema.mjs';

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
if (!values.email || !values.name) throw Error('Supply --email and --name for the first administrator.');
const db = await openDatabase(configuration());
try {
  await initialiseSchema(db);
  await inviteStaff(db, { ...values, role: 'admin' }, 'operator-cli', true);
  console.log(
    'First staff invitation queued. Complete enrolment using the code delivered by the email worker.',
  );
} finally {
  await db.close();
}
