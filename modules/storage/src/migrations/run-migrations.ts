import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import { readRowString } from '../rows/read-row-string.ts';
import { toTypedTables } from '../to-typed-tables.ts';
import type {
  DeclaredOwner,
  DeclaredRevision,
  LedgerRow,
  MigrationResult,
  MigrationStep,
  OwnerSchema,
  Refused,
} from '../types.ts';
import { collectForeignChanges } from './collect-foreign-changes.ts';
import { pickMigrationSteps } from './pick-migration-steps.ts';
import { readCatalog } from './read-catalog.ts';
import { readDeclaredRevision } from './read-declared-revision.ts';

interface LedgerTables {
  readonly storage_revisions: LedgerRow & { readonly applied_at_ms: number };
}

// How many migrations a store that already ran some has still to run. A new store has none to lose by.
// A refusal reads as none, because running them names it.
export async function readPendingCount(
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

// Runs every owner's pending migrations as one transaction. Foreign keys are off around it, so a
// table rebuild's drop can't cascade, and a foreign key check runs before the commit.
export async function runMigrations(
  db: Kysely<unknown>,
  owners: readonly OwnerSchema[],
  atMs: number,
): Promise<MigrationResult> {
  const declared = await readDeclaredOwners(owners);

  if (declared.kind === 'refused') {
    return declared;
  }

  await sql`pragma foreign_keys = off`.execute(db);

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

      const catalog = await readCatalog(transaction);

      const plan = pickMigrationSteps(
        ledger,
        declared.owners,
        catalog.map((entry) => entry.name),
      );

      if (plan.kind === 'refused') {
        throw new MigrationRefusedError(plan);
      }

      for (const step of plan.steps) {
        await runStep(transaction, step, atMs);
      }

      await ensureForeignKeys(transaction, plan.steps);

      return {
        kind: 'migrated',
        applied: plan.steps.map((step) => ({ owner: step.owner, name: step.migration.name })),
        dormant: plan.dormant,
      } satisfies MigrationResult;
    });
  } catch (error) {
    if (error instanceof MigrationRefusedError) {
      return error.result;
    }

    throw error;
  } finally {
    await sql`pragma foreign_keys = on`.execute(db);
  }
}

// Reads each migration's SQL without a database. A migration whose dry run throws, or compiles
// differently on a second run, is refused before anything runs.
async function readDeclaredOwners(
  owners: readonly OwnerSchema[],
): Promise<{ readonly kind: 'declared'; readonly owners: DeclaredOwner[] } | Refused> {
  const declared: DeclaredOwner[] = [];

  for (const owner of owners) {
    const revisions: DeclaredRevision[] = [];

    for (const migration of owner.migrations) {
      try {
        const revision = await readDeclaredRevision(migration);

        revisions.push(revision);
      } catch (error) {
        return {
          kind: 'refused',
          reason: 'revision-failed',
          owner: owner.name,
          detail: `${migration.name}: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    }

    declared.push({ owner: owner.name, revisions });
  }

  return { kind: 'declared', owners: declared };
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
): Promise<void> {
  const before = await readCatalog(transaction);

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
}

// With foreign keys off, the engine checks no reference, deferred or not, so the runner checks
// them all before the commit.
async function ensureForeignKeys(
  transaction: Transaction<unknown>,
  steps: readonly MigrationStep[],
): Promise<void> {
  const violations = await sql`pragma foreign_key_check`.execute(transaction);

  if (violations.rows.length === 0) {
    return;
  }

  throw new MigrationRefusedError({
    kind: 'refused',
    reason: 'commit-failed',
    owner: [...new Set(steps.map((step) => step.owner))].join(', '),
    detail: `${String(violations.rows.length)} rows break a foreign key, in ${[...new Set(violations.rows.map((row) => readRowString(row, 'table') ?? 'an unnamed table'))].join(', ')}`,
  });
}
