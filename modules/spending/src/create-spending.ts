import type { PricedRequest } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { writeCharge } from './charge/write-charge.ts';
import { writeSettled } from './charge/write-settled.ts';
import { SPENDING_KINDS } from './constants.ts';
import { buildListCharges } from './operations/build-list-charges.ts';
import { buildReadSpending } from './operations/build-read-spending.ts';
import { CHARGES_PROJECTION } from './projections/charges-projection.ts';
import { RATES_PROJECTION } from './projections/rates-projection.ts';
import { REQUESTS_PROJECTION } from './projections/requests-projection.ts';
import { buildRatesWorker } from './rates/build-rates-worker.ts';
import { writeRequestCost } from './requests/write-request-cost.ts';
import { addInferenceCost } from './schema/add-inference-cost.ts';
import { SPENDING_MIGRATIONS } from './schema/spending-migrations.ts';
import type {
  Charge,
  FindPrice,
  PaidPort,
  PaidTool,
  ReadZone,
  SecondCurrency,
  Settlement,
  SpendingTables,
} from './types.ts';

export interface SpendingOptions<Tool extends string> {
  // The label of each paid tool of the app, in the order the page shows them.
  readonly tools: Readonly<Record<Tool, string>>;

  // What a model request cost in dollars, or null when nobody knows.
  readonly findPrice: FindPrice;

  // The user's zone, whose midnight starts a day.
  readonly readZone: ReadZone;

  // The second currency of each figure, or null for dollars alone.
  readonly show: SecondCurrency | null;
}

// Records what each model cost, and each tool that costs money for every use. It stops nothing, at any
// price. It names no paid feature: the app gives each one the port of its own tool.
export function createSpending<const Tool extends string>(options: SpendingOptions<Tool>) {
  const readZone = options.readZone;
  const show = options.show;

  const tools = Object.entries<string>(options.tools).map(([tool, label]): PaidTool => ({
    tool,
    label,
  }));

  const kit = defineFeature<SpendingTables>()({
    name: 'spending',

    // None holds a word of the user, so a forget would erase nothing.
    subjects: {
      charge: { shortIDPrefix: 'chg', forget: 'never' },
      request: { shortIDPrefix: 'spq', forget: 'never' },
      rate: { shortIDPrefix: 'spr', forget: 'never' },
    },
    migrations: SPENDING_MIGRATIONS,
    eventMigrations: [addInferenceCost],
  });

  const deps = { tools, readZone };

  const feature = kit.feature({
    about: 'read how much nixie spent on models and tools, and list individual charges.',
    operations: {
      'spending.read': kit.operation(
        buildReadSpending({ ...deps, currency: show?.currency ?? null }),
      ),
      'spending.list-charges': kit.operation(buildListCharges(deps)),
    },
    projections: [
      kit.projection(CHARGES_PROJECTION),
      kit.projection(REQUESTS_PROJECTION),
      kit.projection(RATES_PROJECTION),
    ],
    workers: show === null ? [] : [kit.worker(buildRatesWorker(show))],
  });

  const charge = kit.port(
    (tx, tool: PaidTool, asked: Charge) => writeCharge(tx, readZone, tool.tool, asked),
    { recordsUse: [SPENDING_KINDS.charged] },
  );

  const settle = kit.port(
    (tx, tool: PaidTool, key: string, result: Settlement) =>
      writeSettled(tx, tool.tool, key, result),
    { recordsUse: [SPENDING_KINDS.credited, SPENDING_KINDS.priced] },
  );

  return {
    feature,

    // What one paid feature charges with. Its tool is one of the app's list.
    paidFor: (name: Tool): PaidPort => {
      const tool = tools.find((candidate) => candidate.tool === name);

      invariant(tool !== undefined, `${name} is in the list of paid tools`);

      return {
        charge: (wired, asked) => charge(wired, tool, asked),
        settle: (wired, key, mayBeBilled, reportedDollars) =>
          settle(wired, tool, key, { mayBeBilled, reportedDollars }),
      };
    },

    // Hears each model request once, as it ends.
    recordRequest: kit.port((tx, end: PricedRequest) =>
      writeRequestCost(tx, { findPrice: options.findPrice, readZone }, end),
    ),
  };
}
