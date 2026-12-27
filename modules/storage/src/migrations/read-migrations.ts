import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { toTypedTables } from '../to-typed-tables.ts';
import type { MigrationsRead, OwnerSchema } from '../types.ts';
import { readDeclaredOwners } from './read-declared-owners.ts';
import { readMigrationPlan } from './read-migration-plan.ts';
import type { LedgerTables } from './run-migrations.ts';

// Reads the ledger once, for how many migrations the store ran across every owner, and how many of
// these owners' it still has to run or why it can't.
export async function readMigrations(
  db: Kysely<unknown>,
  owners: readonly OwnerSchema[],
): Promise<MigrationsRead> {
  const declared = await readDeclaredOwners(owners);

  return db.transaction().execute(async (transaction) => {
    const ledgers = await sql`
      select name from sqlite_schema where name = 'storage_revisions'`.execute(transaction);

    if (ledgers.rows.length === 0) {
      return { ran: 0, pending: 0, refusal: null };
    }

    const ledger = await toTypedTables<LedgerTables>(transaction)
      .selectFrom('storage_revisions')
      .select(['owner', 'position', 'name', 'checksum'])
      .execute();

    if (ledger.length === 0) {
      return { ran: 0, pending: 0, refusal: null };
    }

    if (declared.kind === 'refused') {
      return { ran: ledger.length, pending: 0, refusal: declared };
    }

    const plan = await readMigrationPlan(transaction, ledger, declared.owners);

    return plan.kind === 'refused'
      ? { ran: ledger.length, pending: 0, refusal: plan }
      : { ran: ledger.length, pending: plan.steps.length, refusal: null };
  });
}
