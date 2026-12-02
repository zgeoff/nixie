import { budgetPeriods, storedBudgetCountsSchema } from '@heynixie/policy/budget';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { findRenamedBudget } from '../definition/rename-budget-tools';
import type { DefinitionBudget, DefinitionsInForce } from '../types';
import { buildBudgetHash } from '../utils/build-budget-hash';

const repoBudgetSchema = z.object({
  id: z.string(),
  counts: storedBudgetCountsSchema,
  limitMicros: z.number(),
  period: z.enum(budgetPeriods),
  hash: z.string(),
});

const repoBudgetsSchema = z.object({ repoBudgets: z.array(repoBudgetSchema).optional() });

type SeedRecordTables = Readonly<{
  records: { readonly sequence: number; readonly payload: string };
}>;

// The budgets that the repo held at the last accepted seed, which a raised limit may still wait on.
// A seed record from before budgets holds none. A budget that the record holds under the name of a
// tool that a release renamed comes back under the current name, as the budget in force does.
export async function readRepoBudgets(
  db: Kysely<unknown>,
  inForce: DefinitionsInForce,
): Promise<readonly DefinitionBudget[]> {
  const record = await db
    .$extendTables<SeedRecordTables>()
    .selectFrom('records')
    .select('payload')
    .where('sequence', '=', inForce.recordSequence)
    .executeTakeFirstOrThrow();

  const stored = repoBudgetsSchema.parse(JSON.parse(record.payload)).repoBudgets ?? [];

  const held = new Set(stored.map((budget) => budget.id));

  return stored.flatMap((budget): DefinitionBudget[] => {
    const found = findRenamedBudget(budget);

    if (found === null) {
      return [budget];
    }

    if (found.budget.id !== budget.id && held.has(found.budget.id)) {
      return [];
    }

    return [{ ...found.budget, hash: buildBudgetHash(found.budget) }];
  });
}
