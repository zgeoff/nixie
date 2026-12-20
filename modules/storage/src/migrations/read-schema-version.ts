import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { toTypedTables } from '../to-typed-tables.ts';
import type { LedgerTables } from './run-migrations.ts';

// How many migrations the store has run, across every owner. Migrations only ever add to the
// ledger, so the count grows with each upgrade and names the schema a copy holds.
export function readSchemaVersion(db: Kysely<unknown>): Promise<number> {
  return db.transaction().execute(async (transaction) => {
    const ledgers = await sql`
      select name from sqlite_schema where name = 'storage_revisions'`.execute(transaction);

    if (ledgers.rows.length === 0) {
      return 0;
    }

    const counted = await toTypedTables<LedgerTables>(transaction)
      .selectFrom('storage_revisions')
      .select((builder) => builder.fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow();

    return Number(counted.count);
  });
}
