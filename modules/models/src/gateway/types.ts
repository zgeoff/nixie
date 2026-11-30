export type PeriodName = 'day' | 'month';

export interface Measures {
  readonly dollars: number;
  readonly tokens: number;
}

export interface RoutePeriodStatus {
  // the ISO date of the period's first day, in the gateway's zone
  readonly start: string;
  readonly resetsAt: string;
  readonly dollars: number;

  // the limit in force in US dollars, null on a route with none
  readonly limit: number | null;

  // the most a raise of the day reaches, null on the month
  readonly cap: number | null;
  readonly tripped: boolean;

  // when the count first reached the limit, null while it is under
  readonly sinceMs: number | null;
}

export interface ProviderStatus {
  readonly day: RoutePeriodStatus;
  readonly month: RoutePeriodStatus;
}

export interface RouteStatus {
  // the provider whose limits bind the route, empty from a gateway that names none
  readonly provider: string;
  readonly day: RoutePeriodStatus;
  readonly month: RoutePeriodStatus;
}

export interface GatewayStatus {
  readonly zone: string;
  readonly lost: boolean;

  // none from a gateway that holds no provider
  readonly providers: Readonly<Record<string, ProviderStatus>>;
  readonly routes: Readonly<Record<string, RouteStatus>>;
}

// The state of one plan route's login, as the gateway reports it. It holds no token and no email.
export interface PlanLoginStatus {
  readonly status: 'active' | 'failing' | 'needs_login';
  readonly accountID: string | null;
  readonly planType: string | null;
}

// The route ID of each plan route with its login, or the mark that the last read got no answer.
export type PlanLogins =
  | { readonly state: 'read'; readonly routes: Readonly<Record<string, PlanLoginStatus>> }
  | { readonly state: 'unreachable' };

// The last answer, which lives in memory only: it holds no token and no email, and it is never
// written to the database.
export interface PlanLoginsHolder {
  readonly read: () => PlanLogins;
  readonly write: (logins: PlanLogins) => void;
}

export type RefusalCounter =
  | 'route_day'
  | 'route_month'
  | 'provider_day'
  | 'provider_month'
  | 'sandbox';

// The last request that a sandbox's count refused
export interface SandboxRefusal {
  readonly counter: RefusalCounter;
  readonly route: string;

  // the route's provider, empty on a refusal that an older gateway stored
  readonly provider: string;
  readonly atMs: number;
}

export interface SandboxCount {
  readonly dollars: number;
  readonly tokens: number;
  readonly tripped: boolean;
  readonly lastRefusal: SandboxRefusal | null;

  // goes up by one at each write of the sandbox's limit
  readonly limitRevision: number;
}

// A sandbox's own limit in the gateway. A limit with no tokens sets no token limit.
export interface SandboxLimit {
  readonly dollars: number;
  readonly tokens?: number;
}

// The one route or provider that a raise or a count change names
export type LimitTarget =
  | { readonly kind: 'route'; readonly id: string }
  | { readonly kind: 'provider'; readonly id: string };

export interface GatewayRaise {
  readonly target: LimitTarget;
  readonly start: string;
  readonly dollars: number;
}

// One period's count, set to the dollars given
export interface GatewayCountSet {
  readonly target: LimitTarget;
  readonly period: PeriodName;
  readonly start: string;
  readonly dollars: number;
}

// A call that the gateway did not answer, or answered in a way the port does not know, such as a 401
// or a 503 or a reply that is not its own. The reason names it for the log.
export interface Unreachable {
  readonly kind: 'unreachable';
  readonly reason: string;
}

export interface AboveCap {
  readonly kind: 'above_cap';
  readonly route: string | null;
  readonly provider: string | null;
  readonly cap: number;
}

// A raise named a route that has no limit of its own, which its provider's limits bind
export interface NoRouteLimit {
  readonly kind: 'no_route_limit';
  readonly route: string;
}

export interface PeriodEnded {
  readonly kind: 'period_ended';
}

export interface NotFound {
  readonly kind: 'not_found';
}

// A write of the sandbox's limit landed after the read that a conditional patch named
export interface RevisionChanged {
  readonly kind: 'revision_changed';
}

export interface CountReplaced {
  readonly replacedDollars: number;
}

export type Done<Value = undefined> = Value extends undefined
  ? { readonly kind: 'ok' }
  : { readonly kind: 'ok'; readonly value: Value };

// Every call to the gateway's control listener goes through this port. Each call returns its
// outcome as a value, and never throws.
export interface ModelMeter {
  readonly readStatus: () => Promise<Done<GatewayStatus> | Unreachable>;

  // the login of each plan route, by route ID
  readonly readChatGPTLogins: () => Promise<
    Done<Readonly<Record<string, PlanLoginStatus>>> | Unreachable
  >;
  readonly postRaise: (
    raise: GatewayRaise,
  ) => Promise<Done | AboveCap | NoRouteLimit | NotFound | PeriodEnded | Unreachable>;

  // sets one period's count of a route or a provider, and changes no limit. It answers the dollars
  // the period held when the gateway replaced them.
  readonly postCount: (
    change: GatewayCountSet,
  ) => Promise<Done<CountReplaced> | NotFound | PeriodEnded | Unreachable>;

  // sets the sandbox's limit, or null to count only, and sets its count to zero
  readonly putSandbox: (name: string, limit: Measures | null) => Promise<Done | Unreachable>;

  // sets the sandbox's limit whole, or null to count only, and keeps its count. With a revision,
  // the gateway sets it only while the limit's revision is still that one.
  readonly patchSandbox: (
    name: string,
    limit: SandboxLimit | null,
    revision?: number,
  ) => Promise<Done | NotFound | RevisionChanged | Unreachable>;

  readonly readSandbox: (name: string) => Promise<Done<SandboxCount> | NotFound | Unreachable>;
  readonly removeSandbox: (name: string) => Promise<Done | Unreachable>;
}
