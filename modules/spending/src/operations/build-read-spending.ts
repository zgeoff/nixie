import { done } from '@heynixie/kernel';
import type { Operation, ReadTx, WiredReadPort } from '@heynixie/kernel';
import { z } from 'zod';
import { readChargingDay } from '../charge/read-charging-day.ts';
import { readLostCharges } from '../charge/read-lost-charges.ts';
import { readRoom } from '../charge/read-room.ts';
import { readUsed } from '../charge/read-used.ts';
import { PERIODS, READS_SPENDING } from '../constants.ts';
import { toDollars } from '../money/to-dollars.ts';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import { readToday } from '../period/read-today.ts';
import { REQUESTS_PROJECTION } from '../projections/requests-projection.ts';
import { readLimits } from '../settings/read-limits.ts';
import { spendingSettings } from '../settings/spending-settings.ts';
import type { Limits, Rate, SpendingDeps, SpendingScope } from '../types.ts';

const readInput = z.strictObject({});

const readAllowances = z.strictObject({
  day: z.number().nullable(),
  week: z.number().nullable(),
  month: z.number().nullable(),
});

const readUse = z.strictObject({ day: z.number(), week: z.number(), month: z.number() });

const fullPeriod = z.strictObject({
  period: z.enum(PERIODS),
  resetsOn: z.string().nullable(),

  // Whether the period waits because it may hold a charge that nixie can't read.
  isAfterLoss: z.boolean(),
});

const readTool = z.strictObject({
  tool: z.string(),
  label: z.string(),
  allowances: readAllowances,
  used: readUse,

  // The period that keeps the tool from its next call, and the date it works again, or null when the
  // tool waits until its allowance is raised. null with an issue, which says why every tool waits.
  full: fullPeriod.nullable(),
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
  currency: z.string().nullable(),
  rate: readRateOutput.nullable(),
});

const readOutput = z.strictObject({
  day: z.string(),
  tools: z.array(readTool),
  models: z.array(readModel),
  shown: readShownOutput.nullable(),

  // The last date that a charge nixie can't read may carry, while an allowance still waits for a new
  // day, week or month after it.
  lostThrough: z.string().nullable(),
  issues: z.array(z.string()),
});

type SpendingRead = z.infer<typeof readOutput>;

export interface ReadSpendingDeps extends SpendingDeps {
  // null in an app that keeps no exchange rates.
  readonly readRate: WiredReadPort<[currency: string], Rate | null> | null;
}

// The page shows the app's own amounts while it says this, so the user sees them before they save.
const LIMITS_ISSUE =
  "nixie can't read the allowances you set, so every paid tool has stopped. To start them again, save one allowance. All the others then go back to the amounts this app came with, which you see here, so a tool that you turned off can start again.";

const CHARGES_ISSUE =
  "nixie can't read every charge, so every paid tool has stopped. Restart nixie, and it reads them all again. If this line is still here after that, save an allowance. Each allowance then waits for a new day, week or month before its tool works again. That can take up to 4 days for a day, and more than a month for a month. An allowance with No limit doesn't wait.";

const REQUESTS_ISSUE =
  "nixie can't read every model request, so the models may have cost more than this. It reads them all again when it next starts.";

export function buildReadSpending(
  deps: ReadSpendingDeps,
): Operation<SpendingScope, z.infer<typeof readInput>, SpendingRead> {
  return {
    description:
      'Reads what each paid tool used of its allowances, and what each model cost today and this month, in dollars.',
    input: readInput,
    output: readOutput,
    impact: () => READS_SPENDING,
    describe: () => ({ sentence: 'Read what nixie spent', fields: [] }),
    apply: async (tx) => {
      const today = await readToday(tx, deps.readZone);
      const limits = await readLimits(tx);
      const lost = await readLostCharges(tx, limits.lostThrough);
      const hasRequests = await tx.readIsWhole([REQUESTS_PROJECTION.name]);

      const isKnown = limits.isKnown && lost.kind !== 'unknown';
      const tools: SpendingRead['tools'] = [];

      for (const tool of deps.tools) {
        const chargingDay = await readChargingDay(tx, deps.readZone, tool.tool);
        const used = await readUsed(tx, tool.tool, chargingDay);

        // The smallest charge that there is.
        const room = await readRoom(tx, tool, { micros: 1, today: chargingDay });

        tools.push({
          tool: tool.tool,
          label: tool.label,
          allowances: toDollarLimits(limits.limitsOf(tool)),
          used: {
            day: toDollars(used.day),
            week: toDollars(used.week),
            month: toDollars(used.month),
          },
          full:
            isKnown && room.kind === 'no-room'
              ? {
                  period: room.period,
                  resetsOn: room.resetsOn,
                  isAfterLoss:
                    lost.kind === 'through' &&
                    lost.date >= getPeriodBounds(chargingDay, room.period).from,
                }
              : null,
        });
      }

      return done({
        day: today,
        tools,
        models: await readModelCosts(tx, today),
        shown: await readShown(tx, deps.readRate),
        lostThrough: lost.kind === 'through' ? pickLostThrough(lost.date, today) : null,
        issues: [
          ...(limits.isKnown ? [] : [LIMITS_ISSUE]),
          ...(lost.kind === 'unknown' ? [CHARGES_ISSUE] : []),
          ...(hasRequests ? [] : [REQUESTS_ISSUE]),
        ],
      });
    },
  };
}

function toDollarLimits(limits: Limits): SpendingRead['tools'][number]['allowances'] {
  return {
    day: limits.day === null ? null : toDollars(limits.day),
    week: limits.week === null ? null : toDollars(limits.week),
    month: limits.month === null ? null : toDollars(limits.month),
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

async function readShown(
  tx: ReadTx<SpendingScope>,
  readRate: ReadSpendingDeps['readRate'],
): Promise<SpendingRead['shown']> {
  if (readRate === null) {
    return null;
  }

  const read = await spendingSettings.read(tx);

  const currency = read.values.showIn;

  return {
    currency,
    rate: currency === null ? null : await readRate(tx.wired, currency),
  };
}

// null once a new day, week and month have all started after the date, because no total then misses a
// charge.
function pickLostThrough(date: string, today: string): string | null {
  return PERIODS.every((period) => date < getPeriodBounds(today, period).from) ? null : date;
}
