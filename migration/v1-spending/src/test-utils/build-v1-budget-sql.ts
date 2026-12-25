export interface V1BudgetRow {
  readonly id: string;
  readonly counts: string;
  readonly micros: number;
  readonly period: string;
}

// v1's table of the budgets in force, created only when missing, then one row per budget.
export function buildV1BudgetSQL(budgets: readonly V1BudgetRow[]): readonly string[] {
  return [
    'create table if not exists budgets_in_force (budget_id text primary key, counts text not null, limit_micros integer not null, period text not null, hash text not null, updated_sequence integer not null) strict',
    ...budgets.map(
      (budget) =>
        `insert into budgets_in_force values ('${budget.id}', '${budget.counts}', ${String(budget.micros)}, '${budget.period}', 'plum', 1)`,
    ),
  ];
}
