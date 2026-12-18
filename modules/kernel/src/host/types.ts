import type { ChangingOperations } from '../authoring/changing-operations.ts';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { EventEnvelope, KeyRing, Store, SubjectRef } from '../core-tier/types.ts';
import type {
  Answer,
  Check,
  Edit,
  Policy,
  Question,
  QuestionState,
  Ruling,
  RulingReason,
  WithdrawnBy,
} from '../policy/types.ts';
import type { KernelSubjectType, KernelTables } from '../schema/kernel-tables.ts';
import type {
  ActionID,
  Actor,
  AnyFeature,
  AnyOperation,
  Clock,
  Description,
  Effect,
  ForgetResult,
  Hold,
  IDSource,
  InputOf,
  Issue,
  Operation,
  Outcome,
  OutputOf,
  Presence,
  QuestionID,
  RefusalOf,
  SendID,
  SentOf,
  Service,
  WiredPort,
  WiredRead,
  WiredTx,
} from '../types.ts';

export type {
  Check,
  PolicyInput,
  RulingReason,
  Ruling,
  Policy,
  AskChoice,
  UnknownSendChoice,
  ChoiceSpec,
  QuestionReason,
  WithdrawnBy,
  QuestionState,
  Question,
  Edit,
  Answer,
} from '../policy/types.ts';

// ---------------------------------------------------------------------------------------------
// Action results. One shape for every surface.
export type ActionResult<Output = unknown, Refusal = unknown, Sent = unknown> =
  | {
      readonly kind: 'done';
      readonly actionID: ActionID;
      readonly value: Output;
      readonly sources?: readonly SubjectRef[];
      readonly isPrivate?: true;
    }
  | {
      readonly kind: 'refused';
      readonly actionID: ActionID;
      readonly refusal: Refusal;
      readonly sentence?: string;
    }
  | { readonly kind: 'denied'; readonly actionID: ActionID; readonly reason: RulingReason }
  | {
      readonly kind: 'rejected';
      readonly actionID: ActionID;
      readonly byActorID: string;
      readonly note?: string;
    }
  | {
      readonly kind: 'asked';
      readonly actionID: ActionID;
      readonly questionID: QuestionID;
      readonly shortID: string;
      readonly reason?: RulingReason;
    }
  | { readonly kind: 'withdrawn'; readonly actionID: ActionID; readonly by: WithdrawnBy }
  | {
      readonly kind: 'expired';
      readonly actionID: ActionID;
      readonly source: 'operation' | 'policy';
    }
  | {
      readonly kind: 'sending';
      readonly actionID: ActionID;
      readonly sendID: SendID;
      readonly sources?: readonly SubjectRef[];
      readonly isPrivate?: true;
    }
  | {
      readonly kind: 'sent';
      readonly actionID: ActionID;
      readonly outcome: Outcome<Sent>;
      readonly sources?: readonly SubjectRef[];
      readonly isPrivate?: true;
    }
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] }
  | { readonly kind: 'unreachable'; readonly operation: string }
  | { readonly kind: 'revoked'; readonly cause: SubjectRef }
  | { readonly kind: 'failed'; readonly actionID: ActionID; readonly reason: string }

  // The host stopped the action before it committed. hasBegun is true once prepare had started,
  // so work it did outside the store may have run; false means nothing of the action ran.
  | { readonly kind: 'stopped'; readonly hasBegun: boolean }
  | { readonly kind: 'diverged'; readonly operation: string; readonly once: string };

export type ResultOf<O> = ActionResult<OutputOf<O>, RefusalOf<O>, SentOf<O>>;

export type AnswerResult =
  | { readonly kind: 'answered'; readonly result: ActionResult }

  // The work is held, so the approval is kept, and the action runs once nothing holds it.
  | { readonly kind: 'kept'; readonly by: readonly Hold[] }

  // The question stays open, and comes back at that time.
  | { readonly kind: 'later'; readonly untilMs: number }

  // The approval did not run, as when the host stopped. The question stays open when nothing began;
  // after a stop that began a prepare it reads approved, and the next start settles the action.
  | { readonly kind: 'not-run'; readonly result: ActionResult }
  | { readonly kind: 'stale'; readonly current: Description }
  | {
      readonly kind: 'closed';
      readonly state: Exclude<QuestionState<string>, { kind: 'open' }>;
      readonly result: ActionResult | null;
    }
  | { readonly kind: 'invalid-edit'; readonly issues: readonly Issue[] }
  | { readonly kind: 'unknown'; readonly questionID: QuestionID };

export interface KernelScope {
  readonly name: 'kernel';
  readonly tables: KernelTables;
  readonly subjects: KernelSubjectType;
}

// On all of nixie, or on one subject's work.
type HoldOperation = Operation<
  KernelScope,
  { readonly only?: SubjectRef },
  null,
  { readonly code: 'unknown-subject'; readonly subject: SubjectRef }
>;

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type KernelOperations = {
  readonly 'kernel.answer': Operation<KernelScope, Answer, AnswerResult>;
  readonly 'kernel.withdraw': Operation<
    KernelScope,
    { readonly questionID: QuestionID },
    { readonly state: 'withdrawn' | 'closed' },
    { readonly code: 'not-yours' }
  >;
  readonly 'kernel.questions': Operation<KernelScope, QuestionsFilter, readonly Question[]>;
  readonly 'kernel.activity': Operation<KernelScope, ActivityRequest, ActivityPage>;
  readonly 'kernel.result': Operation<
    KernelScope,
    { readonly actionID: ActionID },
    { readonly result: ActionResult | null },
    { readonly code: 'unknown-action' }
  >;
  readonly 'kernel.forget': Operation<KernelScope, { readonly subject: SubjectRef }, ForgetResult>;
  readonly 'kernel.pause': HoldOperation;
  readonly 'kernel.resume': HoldOperation;
  readonly 'kernel.status': Operation<KernelScope, Readonly<Record<string, never>>, Status>;
  readonly 'kernel.actors': Operation<
    KernelScope,
    Readonly<Record<string, never>>,
    readonly InstalledActor[]
  >;
};

// Background work that failed on its last rounds, with the latest reason. A round that succeeds takes it
// off the list.
export interface FailingWorker {
  readonly worker: string;
  readonly times: number;
  readonly sinceMs: number;
  readonly reason: string;
}

export interface Health {
  readonly failing: readonly FailingWorker[];
}

// What stands in the way of work: what is held, and what keeps failing.
export interface Status extends Health {
  readonly holds: readonly Hold[];
}

export interface InstalledActor {
  readonly id: string;
  readonly role: string;
  readonly label: string;
}

export interface QuestionsFilter {
  readonly cause?: SubjectRef;
  readonly state?: QuestionState<string>['kind'];
}

// Oldest first after afterSeq, or, with newestFirst, newest first before beforeSeq (from the newest
// when beforeSeq is left out).
export interface ActivityRequest {
  readonly afterSeq?: number;
  readonly newestFirst?: true;
  readonly beforeSeq?: number;
  readonly limit?: number;

  // Only actions asked from fromMs on, and before toMs.
  readonly fromMs?: number;
  readonly toMs?: number;

  // Only the actions done for this subject, such as a task, and those that made or used it.
  readonly about?: SubjectRef;
}

// nextAfterSeq is the newest seq on the page, to follow new records from; nextBeforeSeq is the
// oldest, to page back from. Each keeps the caller's cursor on an empty page. hasMore says whether
// a record already waits past this page in its order.
export interface ActivityPage {
  readonly records: readonly ActionRecord[];
  readonly nextAfterSeq: number;
  readonly nextBeforeSeq: number | null;
  readonly hasMore: boolean;
}

// ---------------------------------------------------------------------------------------------
export interface ActionAccount {
  readonly sentence: string;
  readonly fields: readonly { readonly label: string; readonly value: string }[];
}

export interface ActionRecord {
  readonly id: ActionID;
  readonly shortID: string;
  readonly operation: string;

  // What the action does, in its feature's words when it ran. Null when nothing was kept, when
  // something it named was forgotten, or when only the actor who asked may read it.
  readonly account: ActionAccount | null;
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
  readonly atMs: number;
  readonly rulings: readonly {
    readonly check: Check['kind'];
    readonly phase: 'before-prepare' | 'commit';
    readonly ruling: Ruling;
    readonly atMs: number;
  }[];
  readonly reads: readonly SubjectRef[];
  readonly sources: readonly SubjectRef[] | 'untraced';
  readonly result: ActionResult['kind'];
  readonly sends: readonly {
    readonly sendID: SendID;
    readonly outcome: Outcome<unknown>['kind'] | 'pending';
    readonly sources: readonly SubjectRef[];
  }[];
}

// ---------------------------------------------------------------------------------------------
// Capabilities.
export interface ActOptions {
  readonly presence?: Presence;
  readonly waitForOutcomeMs?: number;
  readonly signal?: AbortSignal;

  // Names this action for good, such as a thread's message or the nth use of an operation in a
  // script. The same key with the same operation acts once: a repeat, after a crash included, returns
  // what the first became, as it stands now.
  readonly once?: string;
}

export interface Listing {
  readonly operation: string;
  readonly toolName: string;
  readonly description: string;
  readonly input: Record<string, unknown>;
  readonly output: Record<string, unknown>;
  readonly refusal: Record<string, unknown> | null;
  readonly effects: readonly Effect[];
}

export type OperationMap = Readonly<Record<string, AnyOperation | ChangingOperations>>;

export interface UntypedCapability {
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly reach: readonly string[];

  // What its actions may use, beside what they may do. Narrowing only adds limits.
  readonly onlyUses: readonly UseLimit[];
  readonly actUnchecked: (
    name: string,
    input: unknown,
    options?: ActOptions,
  ) => Promise<ActionResult>;
  readonly digest: (
    name: string,
    input: unknown,
  ) =>
    | { readonly kind: 'parsed'; readonly inputDigest: string }
    | { readonly kind: 'invalid'; readonly issues: readonly Issue[] };
  readonly list: () => readonly Listing[];
  readonly readListing: (name: string) => Listing | null;

  // What an earlier action under the key became, or null when none began. It never acts.
  readonly findAction: (name: string, once: string) => Promise<ActionResult | null>;

  // Aborts once a subject of the capability's cause is stopped, so work in its name can end.
  readonly stopped: AbortSignal;
  readonly narrowUnchecked: (
    reach: readonly string[],
    cause: readonly SubjectRef[],
    onlyUses?: readonly UseLimit[],
  ) => UntypedCapability;
  readonly follow: (afterSeq: number, signal: AbortSignal) => AsyncIterable<EventEnvelope>;
}

// Grants an installed actor a capability by its ID.
export type GrantCapability = (
  actorID: string,
  reach: readonly string[],
  cause: readonly SubjectRef[],
  onlyUses?: readonly UseLimit[],
) => UntypedCapability;

export interface Capability<Ops extends OperationMap> extends UntypedCapability {
  readonly reach: readonly (keyof Ops & string)[];
  readonly act: <Name extends keyof Ops & string>(
    name: Name,
    input: InputOf<Ops[Name]>,
    options?: ActOptions,
  ) => Promise<ResultOf<Ops[Name]>>;
  readonly narrow: <Name extends keyof Ops & string>(
    reach: readonly Name[],
    cause: readonly SubjectRef[],
  ) => Capability<Pick<Ops, Name>>;
}

// ---------------------------------------------------------------------------------------------
// The outbox: late outcomes, expired and withdrawn questions, in the kernel's transaction.
export interface LateNotice {
  readonly actionID: ActionID;

  // The operation the action ran, so a receiver can name the call.
  readonly operation: string;

  // The key the caller gave the action, or null when it gave none.
  readonly once: string | null;
  readonly cause: readonly SubjectRef[];
  readonly result: ActionResult;

  // What the user changed on the card before approving.
  readonly edits?: readonly Edit[];

  // The user put the question off. isBack says that the time came, and it waits for an answer again.
  readonly later?: {
    readonly shortID: string;
    readonly untilMs: number;
    readonly isBack: boolean;
    readonly note?: string;
  };
}

export type OutboxReceipt =
  | { readonly kind: 'delivered' }
  | { readonly kind: 'wait'; readonly reason: string };

export type Outbox = WiredPort<[notice: LateNotice], OutboxReceipt>;

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;

export type OperationsOf<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[] = readonly [],
> = UnionToIntersection<Features[number]['operations']> &
  UnionToIntersection<OwnOperationsOf<Services[number]>> &
  KernelOperations;

// What a service's owner declares. A service typed loosely names none, so it can't make every name fit.
type OwnOperationsOf<One> =
  One extends Service<string, infer Owner>
    ? string extends keyof Owner['operations']
      ? never
      : Owner['operations']
    : never;

export interface Deferred<T> {
  readonly get: () => T;
}

// What a distribution starts on an opened installation.
export interface HostSetUp<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[] = readonly Service[],
> extends Pick<
  HostPlan<Features, Services>,
  'features' | 'services' | 'policy' | 'resultsKeptMs' | 'scrubText'
> {
  // The table defineCapabilities returned. Start refuses when its rows and the installed operations
  // differ, which the types can't see for a service whose operations nobody joined to them.
  readonly capabilities: { readonly rows: readonly string[] };
  readonly outbox: Outbox;

  // How long stop waits for a running worker's work before it abandons it. 5 seconds when left out.
  readonly stopTimeoutMs?: number;
}

// The same with the installation's parts by hand, for a distribution that must bind the running host.
export interface HostPlan<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[] = readonly Service[],
> {
  readonly store: Store;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly features: Features;

  // The services this distribution turns on. A feature's use of a service left out refuses start.
  readonly services?: Services;

  // The table defineCapabilities returned. Start refuses when its rows and the installed operations
  // differ, which the types can't see for a service whose operations nobody joined to them.
  readonly capabilities?: { readonly rows: readonly string[] };
  readonly policy: Policy;

  // 5 seconds when left out.
  readonly policyTimeoutMs?: number;

  // How long the log keeps what each action returned. After it, the action's record stays and its
  // result reads as forgotten. Left out, results stay until the user forgets them.
  readonly resultsKeptMs?: number;

  // Cuts every secret value the host knows out of each result, before a caller reads it or the log
  // keeps it. Left out, nothing is cut. An operation's declared secret output still reaches its caller.
  readonly scrubText?: (text: string) => string;

  // The roles this distribution acts as. The installation keeps one stable actor ID for each.
  readonly actors: readonly ActorRole[];
  readonly outbox: Deferred<Outbox>;

  // The subject types of core-tier packages, such as the agent's thread, each declared by its own
  // package. A feature's types come from the feature, so they never appear here.
  readonly coreSubjects: readonly CoreSubjects[];
  readonly bind: (host: Host<OperationsOf<Features, Services>>) => void;
}

// A core-tier package's subject types, such as namespace agent with subjects ['thread'] for
// threads.thread. The package exports it, and the distribution passes it on unchanged.
export interface CoreSubjects {
  readonly namespace: string;
  readonly subjects: readonly string[];
}

export interface ActorRole {
  readonly role: string;
  readonly label: string;
}

// An actor whose ID came from elsewhere, such as an import or a backup of the installation's actors.
export interface ImportedActor {
  readonly role: string;
  readonly id: string;
  readonly label: string;
}

// install: an empty store only. start: an active store only. conversion: a staged store only, with
// no worker, no send and no operation that declares one.
export type StartMode = 'install' | 'start' | 'conversion';

// Each read runs in its own read transaction, or inside the caller's transaction when it passes the
// wired handle, as a port that renders a short ID inside a write must.
export interface ShortIDs {
  readonly readShortID: (subject: SubjectRef, wired?: WiredRead) => Promise<string | null>;
  readonly resolve: (shortID: string, wired?: WiredRead) => Promise<SubjectRef | null>;
}

export interface CapabilityOptions {
  readonly cause?: readonly SubjectRef[];
  readonly transport?: string;

  // The user's own inspection, such as a client's view. Its reads that change nothing and are
  // allowed outright are routine: activity leaves them out, and clients ignore their envelopes.
  readonly inspection?: true;
}

// What a stop left undone: the work of workers it gave up on, and each step that failed.
export interface StopReport {
  readonly abandoned: readonly string[];
  readonly errors: readonly string[];
}

export interface Host<Ops extends OperationMap> {
  readonly shortIDs: ShortIDs;

  // The seq of the newest event in the log, or 0 when the log is empty, so a live stream can open
  // at the head.
  readonly readHeadSeq: () => Promise<number>;
  readonly effects: () => ReadonlyMap<string, readonly Effect[]>;
  readonly capability: <Name extends keyof Ops & string>(
    actor: Actor,
    reach: readonly Name[],
    options?: CapabilityOptions,
  ) => Capability<Pick<Ops, Name>>;
  readonly capabilityAllExcept: <Excluded extends keyof Ops & string>(
    actor: Actor,
    exclude: readonly Excluded[],
    options?: CapabilityOptions,
  ) => Capability<Omit<Ops, Excluded>>;

  // Runs ports in one write transaction outside any action, for the distribution's own upkeep,
  // such as a session's last use. No capability reaches it, and it records no action.
  readonly writePorts: <T>(work: (wired: WiredTx) => Promise<T>) => Promise<T>;

  // Runs read ports in one read transaction outside any action, so the distribution's own reads,
  // such as a step's model role, open no action and can't write. The store has one connection, so
  // a read still waits for a write in progress.
  readonly readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

  // What the server's health route reads. It opens the store, so a store that can't be read rejects.
  readonly readHealth: () => Promise<Health>;

  // Returns within twice the stop timeout. When a transaction still holds the store by then, the
  // store closes once it ends, and the next stop resolves with that close's report.
  readonly stop: () => Promise<StopReport>;

  // Each declared role's actor, as the installation stores it.
  readonly actors: ReadonlyMap<string, Actor>;
}

export type StartResult<Ops extends OperationMap> =
  | { readonly kind: 'started'; readonly host: Host<Ops> }
  | {
      readonly kind: 'refused';
      readonly reason:
        | 'installation'
        | 'key'
        | 'migrate'
        | 'projection'
        | 'prefix-clash'
        | 'core-subjects'
        | 'capabilities'
        | 'duplicate-feature'
        | 'not-installed'
        | 'partial'
        | 'already-installed'
        | 'staged'
        | 'not-staged'
        | 'actors'
        | 'service';
      readonly detail: string;
    };
