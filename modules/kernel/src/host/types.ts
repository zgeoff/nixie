import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { BroughtReach } from '../authoring/to-brought-reach.ts';
import type { EventEnvelope, KeyRing, Store, SubjectRef } from '../core-tier/types.ts';
import type { PassNetwork } from '../network/types.ts';
import type { KernelSubjectType, KernelTables } from '../schema/kernel-tables.ts';
import type {
  ActionID,
  ActionOrigin,
  Actor,
  AnyOperation,
  Clock,
  Description,
  Effect,
  Feature,
  ForgetRefusal,
  ForgetResult,
  Hold,
  IDSource,
  InputOf,
  Issue,
  Log,
  Operation,
  Outcome,
  OutputOf,
  OwnOperationsOf,
  Pin,
  Presence,
  QuestionID,
  RefusalOf,
  SendID,
  SentOf,
  Service,
  WhenUnknown,
  WiredPort,
  WiredRead,
  WiredReadPort,
  WiredTx,
} from '../types.ts';
import type { ActivityPage, ActivityRequest, CanReadAction } from './activity/types.ts';
import type {
  Answer,
  AnsweredAsk,
  Question,
  QuestionState,
  UserEdit,
  WithdrawnBy,
} from './asks/types.ts';
import type { Status } from './health/types.ts';
import type { Outbox } from './outbox/types.ts';
import type { ScrubPayload, TableFacts } from './plan/types.ts';
import type { Policy, RulingReason } from './policy/types.ts';
import type { KernelPorts } from './ports/types.ts';

export type * from './activity/types.ts';
export type * from './asks/types.ts';
export type * from './outbox/types.ts';
export type * from './plan/types.ts';
export type * from './policy/types.ts';
export type * from './ports/types.ts';

// ---------------------------------------------------------------------------------------------
// Action results. One shape for every surface. edits holds what the user changed as they approved the
// action, on each kind that ends or sends it, and is left out when they changed nothing.
export type ActionResult<Output = unknown, Refusal = unknown, Sent = unknown> =
  | {
      readonly kind: 'done';
      readonly actionID: ActionID;
      readonly value: Output;
      readonly sources?: readonly SubjectRef[];
      readonly edits?: readonly UserEdit[];

      // The words of what the action changed: its input's content fields, as it ran. Left out when
      // it changed no data, when nixie kept no words of it or forgot them, and in what kernel.answer
      // and kernel.result return.
      readonly changed?: string;
    }
  | {
      readonly kind: 'refused';
      readonly actionID: ActionID;
      readonly refusal: Refusal;
      readonly sentence?: string;
      readonly edits?: readonly UserEdit[];
    }
  | {
      readonly kind: 'denied';
      readonly actionID: ActionID;
      readonly reason: RulingReason;

      // The same request may go through under the same key, once better evidence comes with it.
      readonly canRetry?: true;
      readonly edits?: readonly UserEdit[];
    }
  | {
      readonly kind: 'rejected';
      readonly actionID: ActionID;
      readonly byActorID: string;
      readonly note?: string;

      // The question the user rejected earlier in the same work, when nixie asked nothing this time.
      readonly earlierShortID?: string;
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

      // What keeps it waiting as this reply is made, which no record keeps.
      readonly heldBy?: readonly Hold[];
      readonly edits?: readonly UserEdit[];
    }
  | {
      readonly kind: 'sent';
      readonly actionID: ActionID;
      readonly outcome: Outcome<Sent>;
      readonly sources?: readonly SubjectRef[];
      readonly edits?: readonly UserEdit[];
    }
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] }
  | { readonly kind: 'unreachable'; readonly operation: string }
  | {
      readonly kind: 'revoked';
      readonly cause: SubjectRef;
      readonly edits?: readonly UserEdit[];
    }
  | {
      readonly kind: 'failed';
      readonly actionID: ActionID;
      readonly reason: string;
      readonly edits?: readonly UserEdit[];
    }

  // The host stopped the action before it committed. hasBegun is true once prepare had started,
  // so work it did outside the store may have run; false means nothing of the action ran.
  | { readonly kind: 'stopped'; readonly hasBegun: boolean }

  // Other input came under a key that already acted.
  | { readonly kind: 'diverged'; readonly operation: string; readonly once: string };

export type ResultOf<O> = ActionResult<OutputOf<O>, RefusalOf<O>, SentOf<O>>;

export type AnswerResult =
  | { readonly kind: 'answered'; readonly result: ActionResult }

  // The approval did not run, as when the host stopped. The question stays open when nothing began;
  // after a stop that began a prepare it reads approved, and the next start settles the action.
  | { readonly kind: 'not-run'; readonly result: ActionResult }

  // The work is held, so the approval is held too, and the action runs once nothing holds it.
  | { readonly kind: 'held'; readonly by: readonly Hold[] }

  // The question stays open, and comes back at that time.
  | { readonly kind: 'later'; readonly untilMs: number }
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
    { readonly proposalID: string },
    { readonly status: 'withdrawn' | 'closed' },
    { readonly code: 'not-yours' | 'not-withdrawable'; readonly message: string }
  >;
  readonly 'kernel.mark-seen': Operation<KernelScope, { readonly questionID: QuestionID }, null>;
  readonly 'kernel.questions': Operation<KernelScope, QuestionsFilter, readonly Question[]>;
  readonly 'kernel.activity': Operation<KernelScope, ActivityRequest, ActivityPage>;
  readonly 'kernel.result': Operation<
    KernelScope,
    { readonly actionID: ActionID },
    {
      readonly result: ActionResult | null;

      // What the action was given, with the user's edit when there was one.
      readonly input:
        | { readonly kind: 'present'; readonly value?: unknown }
        | { readonly kind: 'forgotten' | 'damaged' };
    },
    { readonly code: 'unknown-action' }
  >;
  readonly 'kernel.forget': Operation<
    KernelScope,
    { readonly subject: SubjectRef },
    ForgetResult,
    ForgetRefusal
  >;
  readonly 'kernel.pause': HoldOperation;
  readonly 'kernel.resume': HoldOperation;
  readonly 'kernel.status': Operation<KernelScope, Readonly<Record<string, never>>, Status>;
  readonly 'kernel.actors': Operation<
    KernelScope,
    Readonly<Record<string, never>>,
    readonly KnownActor[]
  >;
};

// On all of nixie, or on one subject's work.
type HoldOperation = Operation<
  KernelScope,
  { readonly only?: SubjectRef },
  null,
  { readonly code: 'unknown-subject'; readonly subject: SubjectRef }
>;

// An actor as kernel.actors lists it: one of the installation's, with its role, or an added one, with
// whether it has retired.
export interface KnownActor {
  readonly id: string;
  readonly label: string;
  readonly role?: string;
  readonly state?: 'active' | 'retired';
}

export interface QuestionsFilter {
  // One question alone, whatever became of it.
  readonly questionID?: QuestionID;
  readonly cause?: SubjectRef;
  readonly state?: QuestionState<string>['kind'];
}

// ---------------------------------------------------------------------------------------------
// Capabilities.
export interface ActOptions {
  readonly presence?: Presence;
  readonly waitForOutcomeMs?: number;
  readonly signal?: AbortSignal;

  // Hears the action's ID in the write that starts it, before any of its work runs, so its caller can
  // tie something to it. It never hears of a repeat. A write that is tried again tells of another ID,
  // and the last one counts.
  readonly onStarted?: (actionID: ActionID) => void;

  // Names this action for good, such as a thread's call. The same key with the same operation acts
  // at most once, and a repeat returns what the first became, as it stands now, or reads a live view
  // of the kernel again. A caller prefixes its key with its own ID.
  readonly once?: string;
}

export interface Listing {
  readonly operation: string;

  // The feature the operation belongs to, with one line that says what the feature is, or null.
  readonly group: { readonly name: string; readonly about: string | null };
  readonly toolName: string;
  readonly description: string;

  // The description, the line about the feature and the words in the schemas come from outside nixie,
  // as those of a feature that another brought do. Whatever shows them to a model marks them.
  readonly isFromOutside: boolean;

  // Every listing of the operation shares these, frozen.
  readonly input: Readonly<Record<string, unknown>>;
  readonly output: Readonly<Record<string, unknown>>;
  readonly refusal: Readonly<Record<string, unknown>> | null;
  readonly effects: readonly Effect[];

  // The input's fields that hold free text, or null when the operation marks none.
  readonly content: readonly string[] | null;

  // How a rule offered on a card pins each argument. One it leaves out is pinned exactly.
  readonly pins: Readonly<Partial<Record<string, Pin>>>;

  // False when a repeat under the same key can't give the result again, such as a secret one. A
  // caller that may have to repeat its work refuses such an operation before it acts.
  readonly keepsResult: boolean;
}

export type OperationMap = Readonly<Record<string, AnyOperation>>;

export interface UntypedCapability {
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly reach: readonly string[];

  // What its actions may use, beside what they may do. Narrowing only adds limits.
  readonly onlyUses: readonly UseLimit[];

  // The caller, for a service that uses a feature's port in the caller's name.
  readonly origin: ActionOrigin;
  readonly actByName: (name: string, input: unknown, options?: ActOptions) => Promise<ActionResult>;
  readonly digest: (
    name: string,
    input: unknown,
  ) =>
    | {
        readonly kind: 'parsed';
        readonly inputDigest: string;

        // the input as the operation reads it, secret fields included
        readonly input: unknown;
      }
    | { readonly kind: 'invalid'; readonly issues: readonly Issue[] };

  // The operations to show the caller now, read in the caller's own transaction. One whose isOffered
  // hides it is left out, and the caller may still ask for it by name.
  readonly listOffered: (wired: WiredRead) => Promise<readonly Listing[]>;

  // One operation the caller may ask for, by its name or its tool name, shown or hidden, or null.
  readonly findListing: (name: string) => Listing | null;

  // The listing's keepsResult for one operation, read without building any listing. An operation
  // outside the capability counts as kept, so acting on it answers that it is unreachable.
  readonly isResultKept: (name: string) => boolean;

  // Whether an action of the operation may do something outside the store: it sends, prepares or starts
  // work that acts later. False for an operation outside the capability, which never acts.
  readonly mayReachOutside: (name: string) => boolean;

  // What the action under the key became, or null when none began. It never acts, and compares no
  // input, so an operation whose input schema changed since still finds it.
  readonly findAction: (name: string, once: string) => Promise<ActionResult | null>;

  // Aborts once a subject of the capability's cause is stopped, so work done in its name can end.
  readonly stopped: AbortSignal;
  readonly narrowByName: (
    reach: readonly string[],
    cause: readonly SubjectRef[],
    onlyUses?: readonly UseLimit[],
  ) => UntypedCapability;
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
    onlyUses?: readonly UseLimit[],
  ) => Capability<Pick<Ops, Name>>;
}

// ---------------------------------------------------------------------------------------------
type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;

export type OperationsOf<
  Features extends readonly Feature[],
  Services extends readonly Service[] = readonly [],
> = UnionToIntersection<Features[number]['operations']> &
  UnionToIntersection<OwnOperationsOf<Services[number]>> &
  KernelOperations;

// What a distribution starts on an opened installation, which already holds the store, the clock,
// the ID source, the key ring and the actors.
export interface HostPlan<
  Features extends readonly Feature[],
  Services extends readonly Service[] = readonly Service[],
> {
  readonly features: Features;

  // The services this distribution turns on; none when left out.
  readonly services?: Services;

  // The table defineCapabilities made, which start refuses when it doesn't fit what is installed.
  readonly capabilities: TableFacts;
  readonly policy: Policy;
  readonly policyTimeoutMs: number;

  // Looks up, from memory and ready before start, the actors added beyond the roles. An active one
  // gets a capability, with its lifetime, a subject type of a feature in the plan, in the cause.
  // Left out, only the roles' actors act.
  readonly findActor?: FindActor;

  // Names every actor added beyond the roles, retired ones included, from memory and ready before
  // start. It only lists them, and findActor alone decides what may act.
  readonly listActors?: ListActors;

  // Whether everyone who delegated the work can be resolved now, such as from its assignment, read
  // from the store or memory as the policy reads. While one can't, the work waits as held work does.
  // Left out, every chain reads as resolved.
  readonly readIsWorkResolved?: WiredReadPort<
    [work: { readonly actor: Pick<Actor, 'id'>; readonly cause: readonly SubjectRef[] }],
    boolean
  >;

  // The user's actor ID. What this actor did or approved stands in for an answer when background work
  // goes to the same place.
  readonly yourActorID: string;

  // The way out of nixie. Left out, no work reaches anything.
  readonly network?: PassNetwork;

  // What becomes of a send when nothing can tell whether it went: ask the user, or fail it and say
  // that it may have gone. By whether its action changes data.
  readonly whenUnknown: { readonly read: WhenUnknown; readonly change: WhenUnknown };

  // How long the log keeps what each action returned. After it, the record of the action stays,
  // and its result reads as expired. Left out, a result stays until the user forgets it.
  readonly resultsKeptMs?: number;

  // Cuts every known secret out of each result, send outcome and failure reason, before a caller
  // reads it or the log keeps it. A distribution that keeps no secret passes text back unchanged.
  readonly scrubText: (text: string) => string;

  // Cuts the secrets that nothing may store, such as the host's root key, out of the payload of each
  // appended event. A distribution that has none passes the payload back unchanged.
  readonly scrubPayload: ScrubPayload;
  readonly outbox: Outbox;

  // Gets each line for the person who runs nixie. Pass one that cuts every known secret.
  readonly log: Log;

  // Asked before a caller other than the user reads anything of one past action. An action it
  // refuses reads as one that doesn't exist. Left out, each caller reads every action.
  readonly canReadAction?: CanReadAction;

  // The name and type of a file a card shows, or null when nothing holds it. Left out, a card shows
  // no file's name.
  readonly readFileFacts?: ReadFileFacts;

  // Hears each approval and rejection of a card that the rules raised, once, in the commit that takes
  // it. What it throws rolls back its own writes alone, and the answer stands.
  readonly onAnswered?: WiredPort<[AnsweredAsk], void>;

  // The ports createKernelPorts made for this distribution, which read this host from its start until
  // it stops.
  readonly ports?: KernelPorts;
}

// The plan with what the installation holds, as the kernel starts it.
export interface KernelPlan<
  Features extends readonly Feature[],
  Services extends readonly Service[] = readonly Service[],
> extends HostPlan<Features, Services> {
  readonly store: Store;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;

  // The roles this distribution acts as. The installation keeps one stable actor ID for each.
  readonly actors: readonly ActorRole[];
}

// An actor the distribution adds beyond its roles, as it stands now.
export type DirectoryEntry =
  | {
      readonly state: 'active';
      readonly actor: Actor;

      // The subject that all the actor's work ends with. The transaction that retires the actor
      // stops it.
      readonly lifetime: SubjectRef;
    }
  | { readonly state: 'retired'; readonly actor: Actor }
  | { readonly state: 'missing' };

export type FindActor = (actorID: string) => DirectoryEntry;

// An actor the distribution added, as it names it now. A retired one stays, so history can name it.
export interface ListedActor {
  readonly actor: Actor;
  readonly lifetime: SubjectRef;
  readonly state: 'active' | 'retired';
}

export type ListActors = () => readonly ListedActor[];

export type ReadFileFacts = WiredReadPort<[file: SubjectRef], FileFacts | null>;

export interface FileFacts {
  readonly name: string;
  readonly type: string;
}

export interface ActorRole {
  readonly role: string;
  readonly label: string;
}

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

export interface StopOptions {
  readonly graceMs: number;
}

// What a stop left undone: the work of workers it gave up on, and each step that failed, which
// includes a grace that ended with work still under way.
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
    reach: readonly (Name | BroughtReach)[],
    options?: CapabilityOptions,
  ) => Capability<Pick<Ops, Name>>;

  // Runs ports in one write transaction outside any action, for the distribution's own upkeep,
  // such as a session's last use. No capability reaches it, and it records no action.
  readonly writePorts: <T>(work: (wired: WiredTx) => Promise<T>) => Promise<T>;

  // Runs read ports in one read transaction outside any action, so the distribution's own reads,
  // such as a step's model role, open no action and can't write. The store has one connection, so
  // a read still waits for a write in progress.
  readonly readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

  // The ID of the copy the store was restored from, from the start that finds the copy's mark until
  // the user resumes nixie, or null.
  readonly restoredFrom: string | null;

  // Starts no new step, round of a worker or send, and lets what is under way commit for graceMs.
  // Then the signals abort, and it returns within twice the stop timeout. A transaction that still
  // holds the store delays its close, whose report the next stop gives. A second stop joins the first.
  readonly stop: (options: StopOptions) => Promise<StopReport>;

  // Each declared role's actor, as the installation stores it.
  readonly actors: ReadonlyMap<string, Actor>;
}

export type StartResult<Ops extends OperationMap> =
  | { readonly kind: 'started'; readonly host: Host<Ops> }
  | {
      readonly kind: 'refused';
      readonly reason:
        | 'installation'
        | 'capabilities'
        | 'key'
        | 'migrate'
        | 'newer-store'
        | 'projection'
        | 'prefix-clash'
        | 'duplicate-feature'
        | 'not-installed'
        | 'partial'
        | 'already-installed'
        | 'staged'
        | 'not-staged'
        | 'actors';
      readonly detail: string;
    };
