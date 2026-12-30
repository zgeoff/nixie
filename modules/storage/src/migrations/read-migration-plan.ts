import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { readRowString } from '../rows/read-row-string.ts';
import type { DeclaredOwner, LedgerRow, MigrationPlan } from '../types.ts';
import { pickMigrationSteps } from './pick-migration-steps.ts';

export async function readMigrationPlan(
  transaction: Transaction<unknown>,
  ledger: readonly LedgerRow[],
  declared: readonly DeclaredOwner[],
): Promise<MigrationPlan> {
  const names = await sql`select name from sqlite_schema`.execute(transaction);

  return pickMigrationSteps(
    ledger,
    declared,
    names.rows.map((row) => readRowString(row, 'name') ?? ''),
  );
}
