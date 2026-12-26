import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { readUsed } from '../charge/read-used.ts';
import { READS_SPENDING } from '../constants.ts';
import { toDollars } from '../money/to-dollars.ts';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import { pickDayEnd } from '../period/pick-day-end.ts';
import { toZonedDate } from '../period/to-zoned-date.ts';
import { CHARGES_PROJECTION } from '../projections/charges-projection.ts';
import { REQUESTS_PROJECTION } from '../projections/requests-projection.ts';
import { readRate } from '../rates/read-rate.ts';
import type { SpendingDeps, SpendingScope } from '../types.ts';

const readInput = z.strictObject({});
const readUse = z.strictObject({ day: z.number(), week: z.number(), month: z.number() });
const readUnpriced = z.strictObject({ day: z.int(), week: z.int(), month: z.int() });

const readTool = z.strictObject({
  tool: z.string(),
  label: z.string(),
  used: readUse,

  // How many charges of each period have an unknown price, so their cost is missing from used.
  unpriced: readUnpriced,
});

const readModel = z.strictObject({
  provider: z.string(),
  model: z.string(),
  today: z.number(),
  thisMonth: z.number(),
  unpricedToday: z.int(),
  unpricedThisMonth: z.int(),
});

const readRateOutput = z.strictObject({ dollars: z.string(), date: z.string() });

const readShownOutput = z.strictObject({
  currency: z.string(),
  rate: readRateOutput.nullable(),
});

const readOutput = z.strictObject({
  day: z.string(),

  // How long the day still lasts in your zone. No event tells of its end, so a page reads again then. A
  // length holds on a browser whose clock is wrong, where an instant doesn't.
  dayEndsInMs: z.int(),
  tools: z.array(readTool),
  models: z.array(readModel),
  shown: readShownOutput.nullable(),
  issues: z.array(z.string()),
});

type SpendingRead = z.infer<typeof readOutput>;

export interface ReadSpendingDeps extends SpendingDeps {
  // The second currency that figures show in, or null for dollars alone.
  readonly currency: string | null;
}

const CHARGES_ISSUE =
  "nixie can't read every charge, so what the paid tools cost may be wrong here. It reads them all again when it next starts.";

const REQUESTS_ISSUE =
  "nixie can't read every model request, so the models may have cost more than this. It reads them all again when it next starts.";

export function buildReadSpending(
  deps: ReadSpendingDeps,
): Operation<SpendingScope, z.infer<typeof readInput>, SpendingRead> {
  return {
    description:
      'Reads what each paid tool cost today, this week and this month, and what each model cost today and this month, in dollars.',
    input: readInput,
    output: readOutput,
    impact: () => READS_SPENDING,
    describe: () => ({ sentence: 'Read what nixie spent', fields: [] }),
    apply: async (tx) => {
      const zone = await deps.readZone(tx.wired);

      const today = toZonedDate(tx.nowMs, zone);

      const hasCharges = await tx.readIsWhole([CHARGES_PROJECTION.name]);
      const hasRequests = await tx.readIsWhole([REQUESTS_PROJECTION.name]);

      const tools: SpendingRead['tools'] = [];

      for (const tool of deps.tools) {
        tools.push({
          tool: tool.tool,
          label: tool.label,
          ...(await readUsed(tx, tool.tool, today)),
        });
      }

      return done({
        day: today,
        dayEndsInMs: pickDayEnd(tx.nowMs, zone) - tx.nowMs,
        tools,
        models: await readModelCosts(tx, today),
        shown:
          deps.currency === null
            ? null
            : { currency: deps.currency, rate: await readRate(tx, deps.currency) },
        issues: [...(hasCharges ? [] : [CHARGES_ISSUE]), ...(hasRequests ? [] : [REQUESTS_ISSUE])],
      });
    },
  };
}

// What each model that ran this month cost, by provider.
async function readModelCosts(
  tx: ReadTx<SpendingScope>,
  today: string,
): Promise<SpendingRead['models']> {
  const month = getPeriodBounds(today, 'month');

  const rows = await tx.db
    .selectFrom('spending_requests')
    .select((builder) => [
      'provider',
      'model',
      builder.fn.sum<number>('micros').as('micros'),
      builder.fn.sum<number>('unpriced').as('unpriced'),
    ])
    .where('date', '>=', month.from)
    .where('date', '<', month.next)
    .groupBy(['provider', 'model'])
    .orderBy('provider')
    .orderBy('model')
    .execute();

  const ofToday = await tx.db
    .selectFrom('spending_requests')
    .select(['provider', 'model', 'micros', 'unpriced'])
    .where('date', '=', today)
    .execute();

  return rows.map((row) => {
    const sameDay = ofToday.find(
      (candidate) => candidate.provider === row.provider && candidate.model === row.model,
    );

    return {
      provider: row.provider,
      model: row.model,
      today: toDollars(sameDay?.micros ?? 0),
      thisMonth: toDollars(row.micros),
      unpricedToday: sameDay?.unpriced ?? 0,
      unpricedThisMonth: row.unpriced,
    };
  });
}
