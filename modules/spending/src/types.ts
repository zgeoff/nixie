import type { ModelUsage, SentTo } from '@heynixie/agent';
import type { FeatureNetwork, WiredPort, WiredRead } from '@heynixie/kernel';
import type { PERIODS } from './constants.ts';

export type Period = (typeof PERIODS)[number];

export interface Settlement {
  readonly mayBeBilled: boolean;
  readonly reportedDollars: number | undefined;
}

export interface Charge {
  readonly inference?: {
    readonly connectionID: string;
    readonly provider: string;
    readonly model: string;
    readonly purpose: string;
    readonly priceBasis: string;
  };

  // The action's ID, or a call and its minute. A tool charges one key once.
  readonly key: string;

  // null is an unknown price.
  readonly dollars: number | null;
}

// What a paid feature needs of whoever keeps the records of what it costs.
export interface PaidPort {
  // For apply, in the commit that queues the send. It refuses nothing.
  readonly charge: WiredPort<[charge: Charge], void>;

  // For record, in the commit that ends the send. false takes the cost back out of the figures.
  readonly settle: WiredPort<
    [key: string, mayBeBilled: boolean, reportedDollars?: number | undefined],
    void
  >;
}

// What one unit of a currency costs in dollars, and the day it did.
export interface Rate {
  readonly dollars: string;
  readonly date: string;
}

// What one unit of each currency costs in dollars, by the currency's code, on one day.
export interface DayRates {
  readonly dollars: Readonly<Record<string, string>>;
  readonly date: string;
}

interface AskedRates {
  readonly network: FeatureNetwork;
  readonly signal: AbortSignal;
}

interface RateSource {
  // Where the rates come from, such as https://rates.example.
  readonly origin: string;

  // The rates of the newest day, or null for an answer that holds none.
  readonly readRates: (asked: AskedRates) => Promise<DayRates | null>;
}

// The currency that each figure also shows in, by its code, such as EUR.
export interface SecondCurrency {
  readonly currency: string;
  readonly rates: RateSource;
}

export type FindPrice = (
  wired: WiredRead,
  model: SentTo,
  usage: ModelUsage,
) => Promise<number | null>;

export type ReadZone = (wired: WiredRead) => Promise<string>;

export interface PaidTool {
  readonly tool: string;
  readonly label: string;
}

export interface SpendingDeps {
  readonly tools: readonly PaidTool[];
  readonly readZone: ReadZone;
}

export interface ChargeRow {
  tool: string;
  key: string;
  subject_id: string;

  // The place of the charge in the log, which gives the charges their order.
  seq: number;
  date: string;

  // null for an unknown price.
  micros: number | null;
  at_ms: number;
  is_credited: number;
}

interface RequestRow {
  date: string;
  provider: string;
  model: string;
  subject_id: string;
  micros: number;

  // How many requests of the day nixie knows no price for.
  unpriced: number;
}

interface RateRow {
  currency: string;
  subject_id: string;
  dollars: string;
  date: string;
}

export interface SpendingTables {
  readonly spending_charges: ChargeRow;
  readonly spending_requests: RequestRow;
  readonly spending_rates: RateRow;
}

export interface SpendingScope {
  readonly name: 'spending';
  readonly tables: SpendingTables;
  readonly subjects: 'spending.charge' | 'spending.request' | 'spending.rate';
}
