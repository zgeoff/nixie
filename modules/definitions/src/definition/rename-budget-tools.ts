import type { BudgetFileEntry } from '@heynixie/policy/budget';
import { findRenamedToolName } from '@heynixie/tools/names';
import type { ToolRenameWarning } from '../types';

export interface RenamedBudgets {
  readonly budgets: readonly BudgetFileEntry[];
  readonly warnings: readonly ToolRenameWarning[];
}

// Moves each budget that counts the calls of a renamed tool to the tool's current name. A budget
// that has the ID of the tool's built-in budget, such as `search-day`, takes the ID of the renamed
// one, so it still sets that budget's limit.
export function renameBudgetTools(entries: readonly BudgetFileEntry[]): RenamedBudgets {
  const warnings: ToolRenameWarning[] = [];

  const budgets = entries.map((entry): BudgetFileEntry => {
    const from = entry.budget.counts.startsWith('tool:') ? entry.budget.counts.slice(5) : null;
    const to = from === null ? null : findRenamedToolName(from);

    if (from === null || to === null) {
      return entry;
    }

    warnings.push({ kind: 'tool_renamed', path: entry.path, from, to });

    const id = ['day', 'month'].some((period) => entry.budget.id === `${from}-${period}`)
      ? `${to}${entry.budget.id.slice(from.length)}`
      : entry.budget.id;

    return { ...entry, budget: { ...entry.budget, id, counts: `tool:${to}` } };
  });

  return { budgets, warnings };
}
