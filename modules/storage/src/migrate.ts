import { collectForeignChanges } from './collect-foreign-changes.ts';
import { createLedger } from './create-ledger.ts';
import { pickMigrationSteps } from './pick-migration-steps.ts';
import type {
  LedgerRow,
  MigrationResult,
  MigrationStep,
  Schema,
  Sql,
  SqlRow,
  Store,
} from './types.ts';

// Runs as one transaction. On any refusal the database and the ledger are exactly as they were
// before the call.
export function migrate(store: Store, schemas: readonly Schema[], atMs: number): MigrationResult {
  let committing: readonly MigrationStep[] | undefined;

  try {
    return store.transaction((sql) => {
      createLedger(store, sql);

      const ledger = sql
        .all('SELECT owner, position, name, checksum FROM storage_revisions')
        .map((row) => parseLedgerRow(row));

      const objectNames = store.readCatalog(sql).map((entry) => entry.name);
      const plan = pickMigrationSteps(ledger, schemas, objectNames);

      if (plan.kind === 'refused') {
        throw new MigrationRefusedError(plan);
      }

      for (const step of plan.steps) {
        runStep(store, sql, step, atMs);
      }

      committing = plan.steps;

      return {
        kind: 'migrated',
        applied: plan.steps.map((step) => ({ owner: step.owner, name: step.name })),
        dormant: plan.dormant,
      };
    });
  } catch (error) {
    if (error instanceof MigrationRefusedError) {
      return error.result;
    }

    // Every statement ran, and the engine refused the commit, such as for a deferred foreign key.
    if (committing !== undefined) {
      return {
        kind: 'refused',
        reason: 'commit-failed',
        owner: [...new Set(committing.map((step) => step.owner))].join(', '),
        detail: `the database refused to commit these revisions: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    throw error;
  }
}

// Only a hand-edited ledger reaches the throw.
function parseLedgerRow(row: SqlRow): LedgerRow {
  const owner = row['owner'];
  const position = row['position'];
  const name = row['name'];
  const checksum = row['checksum'];

  if (
    typeof owner !== 'string' ||
    typeof position !== 'number' ||
    typeof name !== 'string' ||
    typeof checksum !== 'string'
  ) {
    throw new TypeError(
      `storage_revisions holds a malformed row: ${JSON.stringify(row, (_key, value: unknown) => (typeof value === 'bigint' ? String(value) : value))}`,
    );
  }

  return { owner, position, name, checksum };
}

type Refused = Extract<MigrationResult, { kind: 'refused' }>;

// Carries a refusal out of the transaction so the store rolls back everything before it.
class MigrationRefusedError extends Error {
  readonly result: Refused;

  constructor(result: Refused) {
    super(`${result.owner}: ${result.reason}: ${result.detail}`);

    this.name = 'MigrationRefusedError';
    this.result = result;
  }
}

// Compares the catalog around every statement, so a drop followed by an identical create of
// another owner's object is still refused.
function runStep(store: Store, sql: Sql, step: MigrationStep, atMs: number): void {
  for (const [index, statement] of step.statements.entries()) {
    const before = store.readCatalog(sql);

    try {
      sql.run(statement);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);

      throw new MigrationRefusedError({
        kind: 'refused',
        reason: 'revision-failed',
        owner: step.owner,
        detail: `${step.name} statement ${index}: ${reason}`,
      });
    }

    const foreign = collectForeignChanges(step.owner, before, store.readCatalog(sql));

    if (foreign.length > 0) {
      throw new MigrationRefusedError({
        kind: 'refused',
        reason: 'foreign-schema-change',
        owner: step.owner,
        detail: `${step.name} statement ${index} changed ${foreign.map((entry) => `${entry.type} ${entry.name}`).join(', ')}; an owner may change only objects named ${step.owner}_*`,
      });
    }
  }

  store.writeLedger(
    sql,
    'INSERT INTO storage_revisions (owner, position, name, checksum, applied_at_ms) VALUES (?, ?, ?, ?, ?)',
    step.owner,
    step.position,
    step.name,
    step.checksum,
    atMs,
  );
}
