import type { EventEnvelope, JsonValue, KeyRing, Store, SubjectRef } from '../core-tier/types.ts';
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
  Impact,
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
  WiredReadPort,
  WiredTx,
} from '../types.ts';

// ---------------------------------------------------------------------------------------------
// Policy and rulings.
export type Check =
  | { readonly kind: 'new' }
  | {
      readonly kind: 'answer';
      readonly questionID: QuestionID;
      readonly answeredBy: Actor;
      readonly presence: Presence | null;
      readonly atMs: number;
    }
  | {
      readonly kind: 'attempt';
      readonly sendID: SendID;
      readonly attempt: number;
      readonly answeredAtMs: number | null;
    };

export interface PolicyInput {
  readonly check: Check;
  readonly actor: Actor;
  readonly operation: string;
  readonly input: unknown;
  readonly inputDigest: string;

  // The input fields the operation marks as content, or null when it marks none.
  readonly contentArgs: readonly string[] | null;
  readonly impact: Impact;
  readonly effects: readonly Effect[];
  readonly cause: readonly SubjectRef[];
  readonly presence: Presence | null;
  readonly atMs: number;
}

export interface RulingReason {
  readonly text: string;
  readonly credits: readonly { readonly item: SubjectRef; readonly version: number }[];
  readonly detail?: JsonValue;
}

export type Ruling =
  | { readonly kind: 'allow'; readonly reason: RulingReason }
  | { readonly kind: 'deny'; readonly reason: RulingReason }
  | { readonly kind: 'ask'; readonly reason: RulingReason; readonly expiresAtMs?: number };

export type Policy = WiredReadPort<[input: PolicyInput], Ruling>;

// ---------------------------------------------------------------------------------------------
// Questions and answers.
export type AskChoice = 'approve' | 'reject' | 'later';

export type UnknownSendChoice = 'retry' | 'happened' | 'drop';

export interface ChoiceSpec<Choice extends string> {
  readonly choice: Choice;
  readonly label: string;
  readonly takesEdits?: boolean;
}

export type QuestionReason =
  | { readonly kind: 'ruling'; readonly reason: RulingReason; readonly sendID: SendID | null }
  | { readonly kind: 'unknown-send'; readonly sendID: SendID; readonly attempts: number };

export type WithdrawnBy =
  | { readonly kind: 'stop'; readonly cause: SubjectRef }
  | { readonly kind: 'forget'; readonly subject: SubjectRef }

  // Whoever asked took it back.
  | { readonly kind: 'asker' }

  // The subject, which the action uses, changed.
  | { readonly kind: 'changed'; readonly subject: SubjectRef };

export type QuestionState<Choice extends string> =
  | { readonly kind: 'open' }
  | {
      readonly kind: 'answered';
      readonly byActorID: string;
      readonly choice: Choice;
      readonly atMs: number;
      readonly presence: Presence | null;
    }
  | { readonly kind: 'withdrawn'; readonly by: WithdrawnBy; readonly atMs: number }
  | { readonly kind: 'expired'; readonly source: 'operation' | 'policy'; readonly atMs: number };

export interface Question<Choice extends string = string> {
  readonly id: QuestionID;
  readonly shortID: string;
  readonly actionID: ActionID;
  readonly operation: string;
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
  readonly reason: QuestionReason;
  readonly choices: readonly ChoiceSpec<Choice>[];
  readonly description:
    | { readonly kind: 'drawn'; readonly value: Description; readonly version: string }
    | { readonly kind: 'failed' };
  readonly raisedAtMs: number;
  readonly expiry: { readonly atMs: number; readonly source: 'operation' | 'policy' } | null;

  // When the user asked to see it again, or null. It can be answered before then.
  readonly laterUntilMs: number | null;
  readonly state: QuestionState<Choice>;
}

export interface Edit {
  readonly path: readonly (string | number)[];
  readonly value: JsonValue;
}

export interface Answer<Choice extends string = string> {
  readonly questionID: QuestionID;
  readonly choice: Choice;
  readonly seenDescriptionVersion: string | null;
  readonly edits?: readonly Edit[];

  // What the user wrote beside a reject or a later, which the asker reads.
  readonly note?: string;

  // When to ask again. Only a later takes it, and it must have one.
  readonly laterUntilMs?: number;
}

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
  | { readonly kind: 'diverged'; readonly key: JournalKey };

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
  readonly 'kernel.forget': Operation<KernelScope, { readonly subject: SubjectRef }, ForgetResult>;
  readonly 'kernel.pause': Operation<KernelScope, Readonly<Record<string, never>>, null>;
  readonly 'kernel.resume': Operation<KernelScope, { readonly only?: SubjectRef }, null>;
  readonly 'kernel.holds': Operation<KernelScope, Readonly<Record<string, never>>, readonly Hold[]>;
  readonly 'kernel.actors': Operation<
    KernelScope,
    Readonly<Record<string, never>>,
    readonly InstalledActor[]
  >;
};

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
export interface ActionRecord {
  readonly id: ActionID;
  readonly shortID: string;
  readonly operation: string;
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
  readonly journal: JournalKey | null;
}

export interface JournalKey {
  readonly toolUseID: string;
  readonly operation: string;
  readonly count: number;
}

// ---------------------------------------------------------------------------------------------
// Capabilities.
export interface ActOptions {
  readonly presence?: Presence;
  readonly waitForOutcomeMs?: number;
  readonly journal?: JournalKey;
  readonly signal?: AbortSignal;

  // Names this call for good. The same key with the same operation acts once: a repeat, after a
  // crash included, returns what the first call became. Any operation takes it.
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

export type OperationMap = Readonly<Record<string, AnyOperation>>;

export interface UntypedCapability {
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly reach: readonly string[];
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

  // What an earlier call under the key became, or null when none began. It never acts.
  readonly recall: (name: string, once: string) => Promise<ActionResult | null>;

  // Aborts once a subject of the capability's cause is stopped, so work in its name can end.
  readonly stopped: AbortSignal;
  readonly narrowUnchecked: (
    reach: readonly string[],
    cause: readonly SubjectRef[],
  ) => UntypedCapability;
  readonly journal: {
    readonly script: (toolUseID: string, script: string) => Promise<'new' | 'same' | 'changed'>;
    readonly clock: (toolUseID: string, count: number) => Promise<number>;
    readonly random: (toolUseID: string, count: number, bytes: number) => Promise<Uint8Array>;
  };
  readonly follow: (afterSeq: number, signal: AbortSignal) => AsyncIterable<EventEnvelope>;
}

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
  readonly later?: { readonly untilMs: number; readonly isBack: boolean; readonly note?: string };
}

export type OutboxReceipt =
  | { readonly kind: 'delivered' }
  | { readonly kind: 'wait'; readonly reason: string };

export type Outbox = WiredPort<[notice: LateNotice], OutboxReceipt>;

// ---------------------------------------------------------------------------------------------
type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;

export type OperationsOf<Features extends readonly AnyFeature[]> = UnionToIntersection<
  Features[number]['operations']
> &
  KernelOperations;

export interface Deferred<T> {
  readonly get: () => T;
}

export interface HostPlan<Features extends readonly AnyFeature[]> {
  readonly store: Store;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly features: Features;

  // The services this distribution turns on. A feature's use of a service left out refuses start.
  readonly services?: readonly Service[];
  readonly policy: Policy;
  readonly policyTimeoutMs: number;

  // The roles this distribution acts as. The installation keeps one stable actor ID for each.
  readonly actors: readonly ActorRole[];
  readonly outbox: Deferred<Outbox>;

  // The subject types of core-tier packages, such as the agent's thread, each declared by its own
  // package. A feature's types come from the feature, so they never appear here.
  readonly coreSubjects: readonly CoreSubjects[];
  readonly bind: (host: Host<OperationsOf<Features>>) => void;
}

// A core-tier package's subject types, such as namespace agent with subjects ['thread'] for
// agent.thread. The package exports it, and the distribution passes it on unchanged.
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
