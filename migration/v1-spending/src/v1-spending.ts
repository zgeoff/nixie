import type {
  ConversionItem,
  ConversionReport,
  ConversionSession,
  FeatureImporter,
  V1Source,
} from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { collectAllowances } from './collect-allowances.ts';
import type { V1Budget } from './types.ts';

const TABLE = 'budgets_in_force';

// Sets each allowance that a v1 budget of a paid tool held to, as the owner. What v1 charged stays
// behind, so each period starts from nothing.
export function v1Spending(): FeatureImporter {
  return {
    name: 'spending',
    tables: [TABLE],
    check: (source) => {
      const refusals =
        readBudgets(source) === null
          ? [
              {
                code: 'v1-budgets-unreadable',
                detail:
                  'v1 holds a budget that the import cannot read. Restore the v1 data from a backup taken by v1, and import again.',
              },
            ]
          : [];

      return Promise.resolve(refusals);
    },
    run: () => Promise.resolve({ counts: {}, accounted: {}, excluded: [] }),
    convert: (source, session) => runConversion(readBudgets(source) ?? [], session),
    verify: () => Promise.resolve([]),
  };
}

const rows = z.array(
  z.object({
    budget_id: z.string(),
    counts: z.string(),
    limit_micros: z.int().nonnegative(),
    period: z.enum(['day', 'week', 'month']),
  }),
);

function readBudgets(source: V1Source): readonly V1Budget[] | null {
  const read = rows.safeParse(
    source.all('select budget_id, counts, limit_micros, period from budgets_in_force order by 1'),
  );

  return read.success
    ? read.data.map((row) => ({
        budgetID: row.budget_id,
        counts: row.counts,
        limitMicros: row.limit_micros,
        period: row.period,
      }))
    : null;
}

async function runConversion(
  budgets: readonly V1Budget[],
  session: ConversionSession,
): Promise<ConversionReport> {
  const plan = collectAllowances(budgets);
  const applied: ConversionItem[] = [];
  const pending: ConversionItem[] = [];
  const unrepresentable: ConversionItem[] = [...plan.unrepresentable];

  for (const change of plan.changes) {
    const what = `budgets.${change.budgetID}`;

    const result = await session.act('owner', 'spending.set-allowance', change.input);

    match(result)
      .with({ kind: 'done' }, () => {
        applied.push({
          what,
          detail: `the allowance of ${change.input.tool} for a ${change.input.period}`,
        });
      })
      .with({ kind: 'asked' }, () => {
        pending.push({ what, detail: 'waits for the owner to approve it' });
      })
      .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => {
        unrepresentable.push({ what, detail: failed.detail });
      })
      .exhaustive();
  }

  return {
    applied: [...applied, ...plan.unused],
    pending,
    unrepresentable,
    accounted: {
      [TABLE]: {
        kind: 'rows',
        imported: applied.length,
        skipped: plan.unused.length,
        pending: pending.length,
        unrepresentable: unrepresentable.length,
      },
    },
  };
}
