import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import { toTypedTables } from '../to-typed-tables.ts';
import type {
  CatalogEntry,
  LedgerRow,
  MigrationResult,
  MigrationStep,
  OwnerSchema,
  Refused,
} from '../types.ts';
import { collectForeignChanges } from './collect-foreign-changes.ts';
import { readCatalog } from './read-catalog.ts';
import { readDeclaredOwners } from './read-declared-owners.ts';
import { readMigrationPlan } from './read-migration-plan.ts';

export interface LedgerTables {
  readonly storage_revisions: LedgerRow & { readonly applied_at_ms: number };
}

// Runs every owner's pending migrations as one transaction.
export async function runMigrations(
  db: Kysely<unknown>,
  owners: readonly OwnerSchema[],
  atMs: number,
): Promise<MigrationResult> {
  const declared = await readDeclaredOwners(owners);

  if (declared.kind === 'refused') {
    return declared;
  }

  try {
    return await db.transaction().execute(async (transaction) => {
      await sql`create table if not exists storage_revisions (
        owner text not null,
        position integer not null,
        name text not null,
        checksum text not null,
        applied_at_ms integer not null,
        primary key (owner, position)
      ) strict`.execute(transaction);

      const tables = toTypedTables<LedgerTables>(transaction);

      const ledger = await tables
        .selectFrom('storage_revisions')
        .select(['owner', 'position', 'name', 'checksum'])
        .execute();

      const plan = await readMigrationPlan(transaction, ledger, declared.owners);

      if (plan.kind === 'refused') {
        throw new MigrationRefusedError(plan);
      }

      // The steps share a transaction. Between them only the ledger changes, outside the catalog.
      let catalog: readonly CatalogEntry[] | undefined;

      for (const step of plan.steps) {
        catalog ??= await readCatalog(transaction);
        catalog = await runStep(transaction, step, atMs, catalog);
      }

      return {
        kind: 'migrated',
        applied: plan.steps.map((step) => ({ owner: step.owner, name: step.migration.name })),
      } satisfies MigrationResult;
    });
  } catch (error) {
    if (error instanceof MigrationRefusedError) {
      return error.result;
    }

    throw error;
  }
}

// Carries a refusal out of the transaction, so the store rolls back everything before it.
class MigrationRefusedError extends Error {
  readonly result: Refused;

  constructor(result: Refused) {
    super(`${result.owner}: ${result.reason}: ${result.detail}`);

    this.name = 'MigrationRefusedError';
    this.result = result;
  }
}

async function runStep(
  transaction: Transaction<unknown>,
  step: MigrationStep,
  atMs: number,
  before: readonly CatalogEntry[],
): Promise<readonly CatalogEntry[]> {
  try {
    await step.migration.up(transaction);
  } catch (error) {
    throw new MigrationRefusedError({
      kind: 'refused',
      reason: 'revision-failed',
      owner: step.owner,
      detail: `${step.migration.name}: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  const after = await readCatalog(transaction);

  const foreign = collectForeignChanges(step.owner, before, after);

  if (foreign.length > 0) {
    throw new MigrationRefusedError({
      kind: 'refused',
      reason: 'foreign-schema-change',
      owner: step.owner,
      detail: `${step.migration.name} changed ${foreign.map((entry) => `${entry.type} ${entry.name}`).join(', ')}; an owner changes only objects named ${step.owner}_*`,
    });
  }

  await toTypedTables<LedgerTables>(transaction)
    .insertInto('storage_revisions')
    .values({
      owner: step.owner,
      position: step.position,
      name: step.migration.name,
      checksum: step.checksum,
      applied_at_ms: atMs,
    })
    .execute();

  return after;
}
