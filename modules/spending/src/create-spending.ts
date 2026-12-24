import type { PricedRequest } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { WiredReadPort } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { readChargingDay } from './charge/read-charging-day.ts';
import { readRoom } from './charge/read-room.ts';
import { writeCharge } from './charge/write-charge.ts';
import { writeSettled } from './charge/write-settled.ts';
import { SPENDING_KINDS } from './constants.ts';
import { toMicrosUp } from './money/to-micros-up.ts';
import { buildListCharges } from './operations/build-list-charges.ts';
import { buildReadSpending } from './operations/build-read-spending.ts';
import { buildSetAllowance } from './operations/build-set-allowance.ts';
import { buildShowIn } from './operations/build-show-in.ts';
import { CHARGES_PROJECTION } from './projections/charges-projection.ts';
import { REQUESTS_PROJECTION } from './projections/requests-projection.ts';
import { writeRequestCost } from './requests/write-request-cost.ts';
import { SPENDING_MIGRATIONS } from './schema/spending-migrations.ts';
import { spendingSettings } from './settings/spending-settings.ts';
import type {
  Charge,
  FindPrice,
  PaidPort,
  PaidTool,
  Rate,
  ReadZone,
  SpendingTables,
  ToolAllowance,
} from './types.ts';

export interface SpendingOptions<Tool extends string> {
  // The paid tools of the app, in the order the page shows them.
  readonly allowances: Readonly<Record<Tool, ToolAllowance>>;

  // What a model request cost in dollars, or null when nobody knows.
  readonly findPrice: FindPrice;

  // The user's zone, whose midnight starts a day.
  readonly readZone: ReadZone;

  // The day's rate of a currency, or null when there is none. Left out, figures show in dollars alone.
  readonly readRate?: WiredReadPort<[currency: string], Rate | null>;
}

// Keeps an allowance for each tool that costs money for every use, and counts what each model cost. It
// names no paid feature: the app gives each one the port of its own tool.
export function createSpending<const Tool extends string>(options: SpendingOptions<Tool>) {
  const readZone = options.readZone;
  const tools = Object.entries<ToolAllowance>(options.allowances).map((entry) => toPaidTool(entry));

  const kit = defineFeature<SpendingTables>()({
    name: 'spending',

    // None holds a word of the user, and a forgotten setting would raise an allowance.
    subjects: {
      settings: { shortIDPrefix: 'spd', neverForgotten: true },
      charge: { shortIDPrefix: 'chg', neverForgotten: true },
      model: { shortIDPrefix: 'spm', neverForgotten: true },
    },
    migrations: SPENDING_MIGRATIONS,
  });

  const deps = { tools, readZone };

  const feature = kit.feature({
    operations: {
      'spending.read': kit.operation(
        buildReadSpending({ ...deps, readRate: options.readRate ?? null }),
      ),
      'spending.list-charges': kit.operation(buildListCharges(deps)),
      'spending.set-allowance': kit.operation(buildSetAllowance(tools)),
      'spending.show-in': kit.operation(buildShowIn(options.readRate !== undefined)),
    },
    projections: [
      kit.projection(spendingSettings.projection),
      kit.projection(CHARGES_PROJECTION),
      kit.projection(REQUESTS_PROJECTION),
    ],
  });

  const readToolRoom = kit.readPort(async (tx, tool: PaidTool, dollars: number) => {
    const micros = toMicrosUp(dollars);

    const today = await readChargingDay(tx, readZone, tool.tool);

    return readRoom(tx, tool, { micros, today });
  });

  const charge = kit.port(
    (tx, tool: PaidTool, asked: Charge) => writeCharge(tx, readZone, tool, asked),
    { recordsUse: [SPENDING_KINDS.charged, 'spending.settings-changed'] },
  );

  const settle = kit.port(
    (tx, tool: PaidTool, key: string, mayBeBilled: boolean) =>
      writeSettled(tx, tool.tool, key, mayBeBilled),
    { recordsUse: [SPENDING_KINDS.credited] },
  );

  return {
    feature,

    // What one paid feature charges with. Its tool is one of the app's list.
    paidFor: (name: Tool): PaidPort => {
      const tool = tools.find((candidate) => candidate.tool === name);

      invariant(tool !== undefined, `${name} is in the list of paid tools`);

      return {
        readRoom: (wired, dollars) => readToolRoom(wired, tool, dollars),
        charge: (wired, asked) => charge(wired, tool, asked),
        settle: (wired, key, mayBeBilled) => settle(wired, tool, key, mayBeBilled),
      };
    },

    // Hears each model request once, as it ends.
    recordRequest: kit.port((tx, end: PricedRequest) =>
      writeRequestCost(tx, { findPrice: options.findPrice, readZone }, end),
    ),
  };
}

function toPaidTool([tool, allowance]: [string, ToolAllowance]): PaidTool {
  return {
    tool,
    label: allowance.label,
    limits: {
      day: toLimit(allowance.day),
      week: toLimit(allowance.week),
      month: toLimit(allowance.month),
    },
  };
}

function toLimit(dollars: number | undefined): number | null {
  return dollars === undefined ? null : toMicrosUp(dollars);
}
