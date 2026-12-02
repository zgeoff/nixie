import type { BudgetFileEntry } from '@heynixie/policy/budget';
import { findRenamedToolName } from '@heynixie/tools/names';
import type { ToolRenameWarning } from '../types';

export interface RenamedBudgets {
  readonly budgets: readonly BudgetFileEntry[];
  readonly warnings: readonly ToolRenameWarning[];
}

// The budget that counts the calls of a renamed tool, moved to the tool's current name, or null for
// a budget that counts no renamed tool. A budget that has the ID of the tool's built-in budget, such
// as `search-day`, takes the ID of the renamed one, so it still sets that budget's limit.
export function findRenamedBudget<Budget extends { readonly id: string; readonly counts: string }>(
  budget: Budget,
): { readonly budget: Budget; readonly from: string; readonly to: string } | null {
  const from = budget.counts.startsWith('tool:') ? budget.counts.slice(5) : null;
  const to = from === null ? null : findRenamedToolName(from);

  if (from === null || to === null) {
    return null;
  }

  const id = ['day', 'month'].some((period) => budget.id === `${from}-${period}`)
    ? `${to}${budget.id.slice(from.length)}`
    : budget.id;

  return { budget: { ...budget, id, counts: `tool:${to}` }, from, to };
}

// Moves each budget that counts the calls of a renamed tool to the tool's current name. A budget
// that already holds the new ID wins over the renamed one, which is dropped.
export function renameBudgetTools(entries: readonly BudgetFileEntry[]): RenamedBudgets {
  const warnings: ToolRenameWarning[] = [];

  const held = new Set(entries.map((entry) => entry.budget.id));

  const budgets: BudgetFileEntry[] = [];

  for (const entry of entries) {
    const found = findRenamedBudget(entry.budget);

    if (found === null) {
      budgets.push(entry);
      continue;
    }

    warnings.push({ kind: 'tool_renamed', path: entry.path, from: found.from, to: found.to });

    if (found.budget.id === entry.budget.id || !held.has(found.budget.id)) {
      budgets.push({ ...entry, budget: found.budget });
    }
  }

  return { budgets, warnings };
}
