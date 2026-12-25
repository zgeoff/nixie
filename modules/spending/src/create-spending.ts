import type { PricedRequest } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { readRoom } from './charge/read-room.ts';
import { writeCharge } from './charge/write-charge.ts';
import { writeSettled } from './charge/write-settled.ts';
import { SPENDING_KINDS } from './constants.ts';
import { toMicrosUp } from './money/to-micros-up.ts';
import { buildListCharges } from './operations/build-list-charges.ts';
import { buildReadSpending } from './operations/build-read-spending.ts';
import { buildSetAllowance } from './operations/build-set-allowance.ts';
import { readToday } from './period/read-today.ts';
import { CHARGES_PROJECTION } from './projections/charges-projection.ts';
import { RATES_PROJECTION } from './projections/rates-projection.ts';
import { REQUESTS_PROJECTION } from './projections/requests-projection.ts';
import { buildRatesWorker } from './rates/build-rates-worker.ts';
import { writeRequestCost } from './requests/write-request-cost.ts';
import { SPENDING_MIGRATIONS } from './schema/spending-migrations.ts';
import { spendingSettings } from './settings/spending-settings.ts';
import type {
  Charge,
  FindPrice,
  PaidPort,
  PaidTool,
  ReadZone,
  SecondCurrency,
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

  // The second currency of each figure, or null for dollars alone.
  readonly show: SecondCurrency | null;
}

// Keeps an allowance for each tool that costs money for every use, and counts what each model cost. It
// names no paid feature: the app gives each one the port of its own tool.
export function createSpending<const Tool extends string>(options: SpendingOptions<Tool>) {
  const readZone = options.readZone;
  const show = options.show;
  const tools = Object.entries<ToolAllowance>(options.allowances).map((entry) => toPaidTool(entry));

  const kit = defineFeature<SpendingTables>()({
    name: 'spending',

    // None holds a word of the user, and a forgotten setting would raise an allowance.
    subjects: {
      settings: { shortIDPrefix: 'spd', neverForgotten: true },
      charge: { shortIDPrefix: 'chg', neverForgotten: true },
      model: { shortIDPrefix: 'spm', neverForgotten: true },
      rate: { shortIDPrefix: 'spr', neverForgotten: true },
    },
    migrations: SPENDING_MIGRATIONS,
  });

  const deps = { tools, readZone };

  const feature = kit.feature({
    operations: {
      'spending.read': kit.operation(
        buildReadSpending({ ...deps, currency: show?.currency ?? null }),
      ),
      'spending.list-charges': kit.operation(buildListCharges(deps)),
      'spending.set-allowance': kit.operation(buildSetAllowance(tools)),
    },
    projections: [
      kit.projection(spendingSettings.projection),
      kit.projection(CHARGES_PROJECTION),
      kit.projection(REQUESTS_PROJECTION),
      kit.projection(RATES_PROJECTION),
    ],
    workers: show === null ? [] : [kit.worker(buildRatesWorker(show))],
  });

  const readToolRoom = kit.readPort(async (tx, tool: PaidTool, dollars: number) => {
    const micros = toMicrosUp(dollars);

    const today = await readToday(tx, readZone);

    return readRoom(tx, tool, { micros, today });
  });

  const charge = kit.port(
    (tx, tool: PaidTool, asked: Charge) => writeCharge(tx, readZone, tool, asked),
    { recordsUse: [SPENDING_KINDS.charged] },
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
