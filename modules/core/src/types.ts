import type {
  EraseResult,
  EraseTarget,
  EventDraft,
  EventEnvelope,
  EventQuery,
  JsonObject,
  JsonValue,
  KeyRing,
  Projection,
} from '@heynixie/events';
import type { Schema, SqlRow, SqlValue, Store } from '@heynixie/storage';

export type {
  EraseResult,
  EraseTarget,
  EventDraft,
  EventEnvelope,
  EventLog,
  EventQuery,
  JsonObject,
  JsonValue,
  KeyRing,
  ProjectedEvent,
  Projection,
  Ref,
  Reference,
} from '@heynixie/events';

export type { Revision, Schema, Sql, SqlRow, SqlValue, Store } from '@heynixie/storage';

// actorID is a durable UUID, or `system/<feature>` for a feature's worker. Core gives the role
// `owner` one power of its own: settling holds.
export interface Actor {
  readonly actorID: string;
  readonly role: string;
}

export interface Clock {
  // Whole milliseconds since 1970.
  readonly now: () => number;

  // Resolves after the duration, or early on abort. Never rejects.
  readonly sleep: (durationMs: number, signal: AbortSignal) => Promise<void>;
}

export interface Closable {
  readonly close: () => void | Promise<void>;
}

// What an operation, a worker transaction and a receiver get. Reads see every table, only a SELECT
// reads, and the caller parses the fields it reads. Writes happen only through append, whose projections run in this transaction.
export type PayloadOpened =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export type AttachmentOpened =
  | { readonly kind: 'present'; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export interface WriteTx {
  readonly actor: Actor;
  readonly nowMs: number;
  readonly get: (text: string, ...params: SqlValue[]) => SqlRow | undefined;
  readonly all: (text: string, ...params: SqlValue[]) => SqlRow[];
  readonly newID: () => string;

  // Core fills in the event ID, the actor and the time.
  readonly append: (draft: EventDraft) => EventEnvelope;

  // Core scrubs the store after the transaction commits.
  readonly erase: (target: EraseTarget) => EraseResult;

  // Runs work in a nested scope. A throw, or a returned promise, rolls back only work's writes.
  readonly attempt: <T>(work: (tx: WriteTx) => T) => Attempt<T>;

  // Opens one event's sealed payload. Damage is a value, so a caller reports it and never drops
  // it. Throws for an unknown event, and for an event no installed feature owns.
  readonly readPayload: (eventID: string) => PayloadOpened;

  // Opens one attachment of an event of this feature's own. Damage and erasure are values. Throws
  // for another feature's event, and for an attachment the event never had.
  readonly readAttachment: (eventID: string, attachmentID: string) => AttachmentOpened;

  // The same text gives the same lowercase hex under this installation's key, and another feature
  // gets a different one. Lets a feature find a repeat without storing the text.
  readonly fingerprint: (value: string) => string;

  // Withdraws each pending hold whose call ran with every key the scope gives, so it never runs and
  // the owner can't settle it, and returns how many. Throws for an empty scope.
  readonly withdrawHolds: (scope: HoldScope) => number;
}

export type HoldScope = Readonly<Pick<CallContext, 'taskID' | 'jobID'>>;

export type Attempt<T> =
  | { readonly kind: 'returned'; readonly value: T }
  | { readonly kind: 'threw'; readonly error: string };

export type Parsed<Input> =
  | { readonly kind: 'valid'; readonly input: Input }
  | { readonly kind: 'invalid'; readonly issue: string };

// parse gets a frozen copy of plain JSON data and does no I/O. run is synchronous.
interface OperationSteps<Input, Output, Prepared> {
  readonly parse: (input: unknown) => Parsed<Input>;
  readonly run: (tx: WriteTx, input: Input, prepared: Prepared) => Output;
}

// Work that must await, such as running a program in a sandbox, changing and sending nothing, since
// an approval can race a rejection. Core runs it after the policy and before the transaction; a held
// call prepares on approval. A failure answers failed and leaves a held call open.
type Prepare<Input, Prepared> = (
  input: Input,
  signal: AbortSignal,
  scope: PrepareScope,
) => Promise<Prepared>;

// The reads of a transaction, as the call's actor sees them, with no way to write.
export type ReadTx = Pick<
  WriteTx,
  'actor' | 'nowMs' | 'get' | 'all' | 'readPayload' | 'readAttachment'
>;

export interface PrepareScope {
  // Runs work in a read transaction of its own, which ends before read returns, so no transaction
  // spans an await. The run sees the store as it is at commit, so it checks again what it relies
  // on. Throws once prepare has ended.
  readonly read: <T>(work: (tx: ReadTx) => T) => T;

  // The context of the client that made the call, which a held call keeps.
  readonly context: CallContext;
}

// A run that takes a prepared value fails the type check without the prepare that makes it.
export type Operation<Input, Output, Prepared = undefined> = OperationSteps<
  Input,
  Output,
  Prepared
> &
  ([Prepared] extends [undefined]
    ? { readonly prepare?: Prepare<Input, Prepared> }
    : { readonly prepare: Prepare<Input, Prepared> });

// Every operation fits here: its parse gives some input, and its run takes one.
export interface AnyOperation {
  readonly parse: (input: unknown) => Parsed<unknown>;
  readonly prepare?: (input: never, signal: AbortSignal, scope: PrepareScope) => Promise<unknown>;
  readonly run: (tx: WriteTx, input: never, prepared: never) => unknown;
}

// A map from operation name to operation. An interface fits as well as a type literal.
export type Operations<Ops> = { readonly [Name in keyof Ops]: AnyOperation };

// A feature with no operations has no keys; a string index would widen every policy to never.
// oxlint-disable-next-line typescript/no-generated-empty-object-type -- no keys is the meaning
export type NoOperations = Readonly<Record<never, never>>;

export interface WorkContext {
  readonly clock: Clock;

  // Aborted on stop.
  readonly signal: AbortSignal;

  // The transaction's actor is `system/<feature>`.
  readonly transaction: <T>(work: (tx: WriteTx) => T) => T;
}

// Core sleeps everyMs between passes, never overlaps two passes of one worker, and awaits a running
// pass on stop.
export interface Worker {
  readonly name: string;
  readonly everyMs: number;
  readonly run: (ctx: WorkContext) => Promise<void>;
}

// The name is the schema owner and the prefix of every table, operation, projection kind and event
// kind the feature declares: `<name>_items`, `<name>.set`.
export interface Feature<Ops extends Operations<Ops> = NoOperations> {
  readonly name: string;
  readonly schema?: Schema;
  readonly projections?: readonly Projection[];
  readonly operations?: Ops;
  readonly workers?: readonly Worker[];
}

export type InputOf<Op> = Op extends { readonly parse: (input: unknown) => Parsed<infer Input> }
  ? Input
  : never;

export type OutputOf<Op> = Op extends {
  readonly run: (tx: WriteTx, input: never, prepared: never) => infer Output;
}
  ? Output
  : never;

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;

// Any feature, whatever its operations. Core checks each operation when it starts.
export type AnyFeature = Feature<object>;

type OperationsOfFeature<F> = F extends Feature<infer Ops> ? Ops : never;

export type OperationsOf<Features extends readonly AnyFeature[]> = UnionToIntersection<
  OperationsOfFeature<Features[number]>
>;

export type Decision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny'; readonly reason: string }
  | { readonly kind: 'hold'; readonly reason: string };

// What a call works for beyond its actor, such as the task or the scheduled job that made it. Only
// the distribution sets it, when it makes a client, so no operation input can claim it. Core hands
// it to every rule and keeps it on a hold, and gives it no meaning of its own.
export interface CallContext {
  readonly taskID?: string;
  readonly jobID?: string;
}

export interface PolicyCall<Input> {
  readonly actor: Actor;
  readonly operation: string;
  readonly input: Input;
  readonly nowMs: number;

  // Empty for a client made without one.
  readonly context: CallContext;
}

export type Rule<Input> = (call: PolicyCall<Input>) => Decision | Promise<Decision>;

// One rule per operation. Only a returned { kind: 'allow' } admits a call. An operation with no
// rule, and a rule that throws, rejects, returns anything else or runs past the timeout, denies.
export type Policy<Ops> = {
  readonly [Name in keyof Ops & string]?: Rule<InputOf<Ops[Name]>>;
};

export interface Scope {
  // Opens a resource that core closes on stop or on a failed start, in reverse order of opening.
  readonly open: <Handle extends Closable>(
    name: string,
    open: (signal: AbortSignal) => Handle | Promise<Handle>,
  ) => Promise<Handle>;
}

export interface Plan<Features extends readonly AnyFeature[]> {
  readonly store: Store;
  readonly keyRing: KeyRing;
  readonly features: Features;
  readonly policy: Policy<OperationsOf<Features>>;
  readonly clock?: Clock;
  readonly policyTimeoutMs?: number;
  readonly stopTimeoutMs?: number;
}

export type InstallPlan<Features extends readonly AnyFeature[]> = Pick<
  Plan<Features>,
  'store' | 'keyRing' | 'features' | 'clock'
>;

export type Installed =
  | {
      readonly kind: 'installed';
      readonly installationID: string;
      readonly actors: readonly Actor[];
    }
  | {
      readonly kind: 'refused';
      readonly reason: 'already-installed' | 'partial' | 'check' | 'migrate' | 'key';
      readonly detail: string;
    };

export type CallResult<Output> =
  | { readonly kind: 'done'; readonly value: Output }
  | { readonly kind: 'held'; readonly holdID: string; readonly reason: string }
  | { readonly kind: 'denied'; readonly reason: string }
  | { readonly kind: 'invalid'; readonly issue: string }
  | { readonly kind: 'out-of-scope'; readonly operation: string }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'stopped' };

export interface Client<Ops> {
  readonly call: <Name extends keyof Ops & string>(
    operation: Name,
    input: InputOf<Ops[Name]>,
  ) => Promise<CallResult<OutputOf<Ops[Name]>>>;
}

export type Verdict = 'approve' | 'reject';

// A held call as the owner judges it: what it would do, in words its feature drew from what the
// owner may read, so it never quotes a private record or a raw input.
export interface CallCard {
  readonly sentence: string;
  readonly fields: readonly CardField[];
  readonly approveLabel: string;

  // The state the card was drawn from, such as a note's version; never shown. An approval holds only
  // while it is the same, so the owner approves what the card showed.
  readonly drawnFrom: string;

  // false when the feature already knows that approving would change nothing, such as a forget of a
  // note that changed after it was read. The operation still checks every approval.
  readonly canApprove?: false;
}

export interface CardField {
  readonly label: string;
  readonly value: string;
}

export interface Hold {
  readonly holdID: string;
  readonly actor: Actor;
  readonly operation: string;
  readonly input: JsonValue;
  readonly reason: string;
  readonly atMs: number;

  // The context of the client that made the held call.
  readonly context: CallContext;
}

export type Settlement =
  | { readonly kind: 'done'; readonly value: unknown }
  | { readonly kind: 'rejected' }

  // The policy, asked again on approval, refused the call, so it never ran.
  | { readonly kind: 'denied'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'invalid'; readonly issue: string }
  | { readonly kind: 'already-settled'; readonly verdict: Verdict }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'not-owner' }
  | { readonly kind: 'stopped' };

export interface Shutdown {
  readonly closed: readonly string[];

  // Worker passes still running when the stop timeout ran out.
  readonly abandoned: readonly string[];
  readonly errors: readonly string[];
}

export interface Running<Ops> {
  readonly kind: 'running';
  readonly installationID: string;
  readonly actors: () => readonly Actor[];
  readonly client: <const Grant extends keyof Ops & string>(
    actor: Actor,
    grant: readonly Grant[],
    context?: CallContext,
  ) => Client<Pick<Ops, Grant>>;

  // Only an actor with the role `owner` settles.
  readonly settle: (actor: Actor, holdID: string, verdict: Verdict) => Promise<Settlement>;
  readonly holds: () => readonly Hold[];
  readonly history: (query: EventQuery) => readonly EventEnvelope[];

  // Resolves once no worker pass is running.
  readonly idle: () => Promise<void>;

  // Whether every erasure so far is scrubbed from the files on disk.
  readonly cleanup: () => Cleanup;
  readonly stop: () => Promise<Shutdown>;
}

// Pending means an erasure committed but its bytes may still be on disk, because the scrub has not
// yet succeeded. Core retries on its own until it does.
export type Cleanup =
  | { readonly kind: 'clean' }
  | {
      readonly kind: 'pending';
      readonly sinceMs: number;
      readonly attempts: number;
      readonly lastError: string;
    };

export type StartStep = 'build' | 'check' | 'migrate' | 'project';

export interface Failed {
  readonly kind: 'failed';
  readonly step: StartStep;
  readonly error: string;
  readonly closed: readonly string[];
}

export type Started<Ops> = Running<Ops> | Failed;
