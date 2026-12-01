import type { Clock } from '@heynixie/clock';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, Log } from '@heynixie/log/records';
import type { ModelMeter, PeriodName, PlanLoginsHolder } from '@heynixie/models';

export type {
  Measures,
  RoutePeriodStatus,
  ProviderStatus,
  RouteStatus,
  GatewayStatus,
  PlanLoginStatus,
  PlanLogins,
  PlanLoginsHolder,
  RefusalCounter,
  SandboxRefusal,
  SandboxCount,
  SandboxLimit,
  LimitTarget,
  GatewayRaise,
  GatewayCountSet,
  Unreachable,
  AboveCap,
  NoRouteLimit,
  PeriodEnded,
  NotFound,
  RevisionChanged,
  CountReplaced,
  Done,
  ModelMeter,
  PeriodName,
} from '@heynixie/models';

export type SpendMeasure = 'turns';

// The limits that nixie holds itself, as the models config sets them. The gateway holds each
// route's dollars, and nixie counts the turns.
export interface SpendTurnLimits {
  readonly dayTurns: number;
  readonly dayTurnCap: number;
  readonly monthTurns: number;
}

export interface SpendContext {
  readonly gateway: ModelMeter;
  readonly log: Log;
  readonly clock: Clock;

  // the zone in which the day and the month start, the time tool's default zone
  readonly zone: string;
  readonly limits: SpendTurnLimits;
  readonly definitions: () => Definitions;

  // the last answer of the gateway's plan logins, which a step on a plan profile reads
  readonly planLogins: PlanLoginsHolder;

  // the currency that the client shows beside each dollar figure, absent when the config sets none
  readonly display?: DisplayRates;
}

// The rate of one US dollar in another currency, from the outside
export interface RateSource {
  // null when the source gives no rate for the currency
  readonly readRate: (currency: string) => Promise<number | null>;
}

// The last rate that the source gave, which the client shows beside each US dollar figure
export interface DisplayRates {
  readonly currency: string;

  // the rate now, or null while no read has given one
  readonly readRate: () => Promise<number | null>;
}

// What the stop is now, for the whole of nixie: the gateway does not answer, it lost its count, or
// the turn count reached a limit. A route that reached its dollar limit holds only its own work, so
// it is a RouteTrip and never a state of this stop.
export type SpendStop =
  | { readonly state: 'clear' }
  | { readonly state: 'unreachable' }
  | { readonly state: 'lost' }
  | {
      readonly state: 'tripped';
      readonly period: PeriodName;

      // the ISO date of the period's first day, which a raise names
      readonly start: string;
      readonly measure: SpendMeasure;
      readonly limit: number;
      readonly spent: number;
      readonly at: number;
      readonly resetsAt: number;
      readonly canRaise: boolean;

      // the most a raise reaches
      readonly cap: number;
    };

// A provider that reached its day or month limit in US dollars. The work on every route of the
// provider waits.
export interface ProviderTrip {
  readonly provider: string;

  // the provider's routes in the gateway's status, which the stop holds
  readonly routes: readonly string[];
  readonly period: PeriodName;

  // the ISO date of the period's first day, which a raise names
  readonly start: string;
  readonly limit: number;
  readonly spent: number;
  readonly at: number;
  readonly resetsAt: number;
  readonly canRaise: boolean;

  // the most a raise of the day reaches, null on the month
  readonly cap: number | null;
}

// A route that reached its day or month limit in US dollars. Only the work on the route waits.
export interface RouteTrip {
  readonly route: string;
  readonly period: PeriodName;

  // the ISO date of the period's first day, which a raise names
  readonly start: string;
  readonly limit: number;
  readonly spent: number;
  readonly at: number;
  readonly resetsAt: number;
  readonly canRaise: boolean;

  // the most a raise of the day reaches, null on the month
  readonly cap: number | null;
}

interface SpendRaiseTable {
  readonly start: string;
  readonly dollars: number;
  readonly tokens: number;
  readonly turns: number;
  readonly raised_by: string;
  readonly at: number;
  readonly updated_sequence: number;
}

interface SpendProviderRaiseTable {
  readonly provider_id: string;
  readonly start: string;
  readonly dollars: number;
  readonly raised_by: string;
  readonly at: number;
  readonly updated_sequence: number;
}

interface SpendRouteRaiseTable {
  readonly route_id: string;
  readonly start: string;
  readonly dollars: number;
  readonly raised_by: string;
  readonly at: number;
  readonly updated_sequence: number;
}

interface SpendTurnTable {
  readonly bucket_start: number;
  readonly turns: number;
}

interface SpendTurnsFoldedTable {
  readonly id: number;
  readonly through_sequence: number;
}

interface SpendStopTable {
  readonly id: number;
  readonly reason: string;
  readonly period: string | null;
  readonly measure: string | null;
  readonly limit_amount: number | null;
  readonly spent_amount: number | null;
  readonly at: number;
  readonly resets_at: number | null;
  readonly updated_sequence: number;
}

interface SpendRouteStopTable {
  readonly route_id: string;
  readonly period: string;
  readonly limit_amount: number;
  readonly spent_amount: number;
  readonly at: number;
  readonly resets_at: number;
  readonly updated_sequence: number;
}

interface SpendProviderStopTable {
  readonly provider_id: string;
  readonly period: string;
  readonly limit_amount: number;
  readonly spent_amount: number;
  readonly at: number;
  readonly resets_at: number;
  readonly routes: string;
  readonly updated_sequence: number;
}

interface SpendProviderHoldTable {
  readonly task_id: string;
  readonly provider_id: string;
  readonly updated_sequence: number;
}

interface SpendRouteHoldTable {
  readonly task_id: string;
  readonly route_id: string;
  readonly updated_sequence: number;
}

// The log's own table, which the readers of a stop join for the time of its record
interface RecordTimeTable {
  readonly sequence: number;
  readonly recorded_at: number;
}

export type SpendTables = CheckedTables<
  Readonly<{
    spend_raises: SpendRaiseTable;
    spend_route_raises: SpendRouteRaiseTable;
    spend_provider_raises: SpendProviderRaiseTable;
    spend_turns: SpendTurnTable;
    spend_turns_folded: SpendTurnsFoldedTable;
    spend_stop: SpendStopTable;
    spend_route_stops: SpendRouteStopTable;
    spend_route_holds: SpendRouteHoldTable;
    spend_provider_stops: SpendProviderStopTable;
    spend_provider_holds: SpendProviderHoldTable;
    records: RecordTimeTable;
  }>,
  'records'
>;
