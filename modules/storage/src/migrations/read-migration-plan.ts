import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { readRowString } from '../rows/read-row-string.ts';
import type { DeclaredOwner, LedgerRow, MigrationPlan } from '../types.ts';
import { pickMigrationSteps } from './pick-migration-steps.ts';

// Only an owner with no ledger rows needs the check for objects left behind. The planner
// rejects the reserved owners before looking for objects under their prefixes.
export async function readMigrationPlan(
  transaction: Transaction<unknown>,
  ledger: readonly LedgerRow[],
  declared: readonly DeclaredOwner[],
): Promise<MigrationPlan> {
  const recorded = new Set(ledger.map((row) => row.owner));

  if (declared.every((owner) => recorded.has(owner.owner))) {
    return pickMigrationSteps(ledger, declared, []);
  }

  const names = await sql`select name from sqlite_schema`.execute(transaction);

  return pickMigrationSteps(
    ledger,
    declared,
    names.rows.map((row) => readRowString(row, 'name') ?? ''),
  );
}
