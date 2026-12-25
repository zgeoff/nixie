import type { ConversionItem } from '@heynixie/v1-import/extension';
import type { Period, V1Budget } from './types.ts';

interface AllowanceChange {
  // The v1 budget with the lowest limit of its tool and period, which is the one that stopped the tool.
  readonly budgetID: string;
  readonly input: { readonly tool: string; readonly period: Period; readonly dollars: number };
}

export interface AllowancePlan {
  readonly changes: readonly AllowanceChange[];

  // A budget that v2 has no allowance for, or whose tool has a lower one in the same period.
  readonly unrepresentable: readonly ConversionItem[];
}

const TOOLS: ReadonlyMap<string, string> = new Map([
  ['tool:web.search', 'web.search'],
  ['tool:image.draw', 'images.draw'],
  ['tool:call', 'calls.minute'],
]);

// Why v2 has no allowance for what a budget counts.
const DROPPED: ReadonlyMap<string, string> = new Map([
  ['spend', 'v2 sets no cap on model spending: set one at the provider'],
  ['tool:audio.listen', 'dropped: v2 never stops a question about a recording for what it costs'],
]);

const MICROS_IN_DOLLAR = 1_000_000;

// The allowance that each v1 budget becomes. v2 holds one for each tool and period, so the lowest of
// several wins.
export function collectAllowances(budgets: readonly V1Budget[]): AllowancePlan {
  const changes = new Map<string, AllowanceChange>();

  const unrepresentable: ConversionItem[] = [];

  for (const budget of budgets.toSorted((left, right) => left.limitMicros - right.limitMicros)) {
    const what = `budgets.${budget.budgetID}`;
    const tool = TOOLS.get(budget.counts);

    if (tool === undefined) {
      const detail = DROPPED.get(budget.counts) ?? `v2 has no paid tool for ${budget.counts}`;

      unrepresentable.push({ what, detail });
      continue;
    }

    const place = `${tool} ${budget.period}`;
    const lowest = changes.get(place);

    if (lowest === undefined) {
      const dollars = budget.limitMicros / MICROS_IN_DOLLAR;

      changes.set(place, {
        budgetID: budget.budgetID,
        input: { tool, period: budget.period, dollars },
      });
    } else {
      unrepresentable.push({
        what,
        detail: `left out, because the budget ${lowest.budgetID} of the same tool is lower`,
      });
    }
  }

  return { changes: [...changes.values()], unrepresentable };
}
