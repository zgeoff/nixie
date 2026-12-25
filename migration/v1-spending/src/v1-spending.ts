import type { ConversionReport, FeatureImporter, V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';

const BUDGETS = 'budgets_in_force';
const SEARCH_CALLS = 'search_calls';

// Drops each budget that v1 held to and its limits on searches and on turns, and names them in the
// report. What v1 charged and counted stays behind too, so each period starts from nothing.
export function v1Spending(): FeatureImporter {
  return {
    name: 'spending',
    tables: [BUDGETS, SEARCH_CALLS],
    check: () => Promise.resolve([]),
    run: (source) =>
      Promise.resolve({
        counts: {},
        accounted: {},
        excluded: [
          {
            table: SEARCH_CALLS,
            rows: readSearchDayCount(source),
            reason: 'v1 counts of searches; nixie limits none',
          },
        ],
      }),
    convert: (source) =>
      Promise.resolve(buildReport(readBudgetIDs(source), readSearchDayCount(source))),
    verify: () => Promise.resolve([]),
  };
}

const countRow = z.object({ days: z.int() });

function readSearchDayCount(source: V1Source): number {
  return countRow.parse(source.get('select count(*) as days from search_calls')).days;
}

const DROPPED = 'dropped, because nixie shows costs and caps none: set a cap at the provider';

const CALLS_DROPPED =
  'dropped if v1 had voice on, because nixie shows costs and caps none: set a cap at the provider';

const TURNS_DROPPED =
  'dropped if v1 had its spending stop on, because nixie limits no turns: a cap at the provider limits what they cost';

// The budgets that v1 held each paid tool and each call to when its definitions named no budget with
// the same ID. They were in v1's code, so no table holds them.
const BUILT_IN_BUDGETS: readonly (readonly [budgetID: string, detail: string])[] = [
  ['audio.listen-day', DROPPED],
  ['audio.listen-month', DROPPED],
  ['call-day', CALLS_DROPPED],
  ['call-month', CALLS_DROPPED],
  ['image.draw-day', DROPPED],
  ['image.draw-month', DROPPED],
  ['web.search-day', DROPPED],
  ['web.search-month', DROPPED],
];

// The report always names the limits on searches and on turns: v1 kept them in its settings file,
// which the import doesn't read, and had a number of its own for each one that the file left out. The
// same file turned calls and the limits on turns on, so their lines say what they depend on.
function buildReport(budgetIDs: readonly string[], searchDays: number): ConversionReport {
  const dropped = new Map([
    ...BUILT_IN_BUDGETS,
    ...budgetIDs.map((budgetID) => [budgetID, DROPPED] as const),
  ]);

  return {
    applied: [],
    pending: [],
    unrepresentable: [
      ...[...dropped]
        .toSorted(([left], [right]) => (left < right ? -1 : 1))
        .map(([budgetID, detail]) => ({ what: `budgets.${budgetID}`, detail })),
      { what: 'search.daily_call_cap', detail: DROPPED },
      { what: 'models.limits.day.turns', detail: TURNS_DROPPED },
      { what: 'models.limits.month.turns', detail: TURNS_DROPPED },
    ],
    accounted: {
      [BUDGETS]: {
        kind: 'rows',
        imported: 0,
        skipped: 0,
        pending: 0,
        unrepresentable: budgetIDs.length,
      },
      [SEARCH_CALLS]: {
        kind: 'rows',
        imported: 0,
        skipped: searchDays,
        pending: 0,
        unrepresentable: 0,
      },
    },
  };
}

const budgetRows = z.array(z.object({ budget_id: z.string() }));

function readBudgetIDs(source: V1Source): readonly string[] {
  return budgetRows
    .parse(source.all('select budget_id from budgets_in_force order by 1'))
    .map((row) => row.budget_id);
}
