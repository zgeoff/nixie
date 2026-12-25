import type { ModelUsage, SentTo } from '@heynixie/agent';
import type { FeatureNetwork, WiredPort, WiredRead, WiredReadPort } from '@heynixie/kernel';
import type { SettingsTables } from '@heynixie/settings';
import type { PERIODS } from './constants.ts';

export type Period = (typeof PERIODS)[number];

// A paid tool of the app, with the dollars it starts with for each period. One left out has no limit.
export type ToolAllowance = { readonly label: string } & Readonly<Partial<Record<Period, number>>>;

export interface Charge {
  // The action's ID, or a call and its minute. A tool charges one key once.
  readonly key: string;
  readonly dollars: number;
}

// resetsOn is the date the full period starts again, such as 2026-11-04, or null when nixie can't read
// the allowance.
export type Room =
  | { readonly kind: 'room' }
  | { readonly kind: 'no-room'; readonly period: Period; readonly resetsOn: string | null };

// What a paid feature needs of whoever keeps its allowance.
export interface PaidPort {
  // For check, so nobody approves a call that has no room.
  readonly readRoom: WiredReadPort<[dollars: number], Room>;

  // For apply, in the commit that queues the send.
  readonly charge: WiredPort<[charge: Charge], Room>;

  // For record, in the commit that ends the send. false gives the money back.
  readonly settle: WiredPort<[key: string, mayBeBilled: boolean], void>;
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

export interface RateSource {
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

// An amount for each period, in millionths of a dollar. null is no limit.
export type Limits = Readonly<Record<Period, number | null>>;

export interface PaidTool {
  readonly tool: string;
  readonly label: string;
  readonly limits: Limits;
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
  micros: number;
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

export type SpendingTables = SettingsTables<'spending', 'settings'> & {
  readonly spending_charges: ChargeRow;
  readonly spending_requests: RequestRow;
  readonly spending_rates: RateRow;
};

export interface SpendingScope {
  readonly name: 'spending';
  readonly tables: SpendingTables;
  readonly subjects: 'spending.settings' | 'spending.charge' | 'spending.request' | 'spending.rate';
}
