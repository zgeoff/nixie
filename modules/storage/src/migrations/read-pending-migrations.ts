import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { toTypedTables } from '../to-typed-tables.ts';
import type { OwnerSchema } from '../types.ts';
import { pickMigrationSteps } from './pick-migration-steps.ts';
import { readCatalog } from './read-catalog.ts';
import { readDeclaredOwners } from './read-declared-owners.ts';
import type { LedgerTables } from './run-migrations.ts';

// How many migrations a store that already ran some still has to run. A new store has nothing to
// lose, so it counts none. A plan that runMigrations would refuse counts none too, because running
// them names the refusal and changes nothing.
export async function readPendingMigrations(
  db: Kysely<unknown>,
  owners: readonly OwnerSchema[],
): Promise<number> {
  const declared = await readDeclaredOwners(owners);

  if (declared.kind === 'refused') {
    return 0;
  }

  return db.transaction().execute(async (transaction) => {
    const ledgers = await sql`
      select name from sqlite_schema where name = 'storage_revisions'`.execute(transaction);

    if (ledgers.rows.length === 0) {
      return 0;
    }

    const ledger = await toTypedTables<LedgerTables>(transaction)
      .selectFrom('storage_revisions')
      .select(['owner', 'position', 'name', 'checksum'])
      .execute();

    const catalog = await readCatalog(transaction);

    const plan = pickMigrationSteps(
      ledger,
      declared.owners,
      catalog.map((entry) => entry.name),
    );

    return plan.kind === 'refused' || ledger.length === 0 ? 0 : plan.steps.length;
  });
}
