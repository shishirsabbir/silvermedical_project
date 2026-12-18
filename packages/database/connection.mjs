import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import pg from 'pg';

function sqliteQueries(connection) {
  return {
    async all(sql, params = []) {
      return connection.prepare(sql).all(...params);
    },
    async get(sql, params = []) {
      return connection.prepare(sql).get(...params);
    },
    async run(sql, params = []) {
      const result = connection.prepare(sql).run(...params);
      return { changes: Number(result.changes) };
    },
  };
}

function postgresQueries(connection) {
  async function query(sql, params = []) {
    let index = 0;
    const statement = sql.replace(/\?/g, () => '$' + ++index);
    return connection.query(statement, params);
  }
  return {
    async all(sql, params) {
      return (await query(sql, params)).rows;
    },
    async get(sql, params) {
      return (await query(sql, params)).rows[0];
    },
    async run(sql, params) {
      return { changes: (await query(sql, params)).rowCount };
    },
  };
}

export async function openDatabase({ sqlitePath, databaseUrl }) {
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    return {
      ...postgresQueries(pool),
      dialect: 'postgres',
      async transaction(work) {
        for (let attempt = 0; ; attempt++) {
          const client = await pool.connect();
          try {
            await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
            const result = await work(postgresQueries(client));
            await client.query('COMMIT');
            return result;
          } catch (error) {
            await client.query('ROLLBACK');
            if (attempt >= 4 || !['40001', '40P01'].includes(error.code)) throw error;
          } finally {
            client.release();
          }
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  if (sqlitePath !== ':memory:') await mkdir(dirname(sqlitePath), { recursive: true });
  const sqlite = new DatabaseSync(sqlitePath);
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000');
  const queries = sqliteQueries(sqlite);
  // A transaction spans several awaits. Queue reads as well as writes so another
  // request cannot observe or modify uncommitted work on this connection.
  let pending = Promise.resolve();
  function exclusive(action) {
    const next = pending.then(action);
    pending = next.catch(() => {});
    return next;
  }
  return {
    dialect: 'sqlite',
    all: (...args) => exclusive(() => queries.all(...args)),
    get: (...args) => exclusive(() => queries.get(...args)),
    run: (...args) => exclusive(() => queries.run(...args)),
    transaction: (work) =>
      exclusive(async () => {
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          const value = await work(queries);
          sqlite.exec('COMMIT');
          return value;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      }),
    close: () => exclusive(() => sqlite.close()),
  };
}
