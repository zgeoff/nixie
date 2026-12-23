// The kernel's public types. Every hook that runs inside a write transaction is async (Kysely).
// Inside one, await only database work on that transaction.
import type { z } from 'zod';
import type { ReadOwnActions } from './act/types.ts';
import type { SubjectID } from './authoring/field.ts';
import type {
  AttachmentOpened,
  DerivedAttachments,
  EventEnvelope,
  EventID,
  JsonValue,
  MemoryProjection,
  NewEvent,
  PayloadOpened,
  Projection,
  ReadDb,
  SubjectRef,
  SubjectState,
} from './core-tier/types.ts';
import type { Declined } from './feature-kit/declined.ts';
import type { KitHandle, kitKey } from './feature-kit/kit-key.ts';
import type { PastHold, StoreHold } from './holds/types.ts';
import type {
  FileFacts,
  OperationMap,
  Policy,
  PolicyInput,
  Question,
  Ruling,
} from './host/types.ts';
import type { Worker } from './host/workers/types.ts';
import type { ForgetResult } from './kernel-ops/forget/types.ts';
import type { Contact, Destination } from './places/types.ts';
import type { Send } from './sends/types.ts';
import type { ServiceUse } from './service/types.ts';
import type { WiredRead, WiredTx } from './transactions/types.ts';

export type { Log, LogFields } from '@heynixie/logger';
export type * from './host/health/types.ts';
export type * from './host/types.ts';
export type * from './host/workers/types.ts';
export type * from './network/types.ts';
export type * from './places/types.ts';
export type * from './kernel-ops/forget/types.ts';
export type * from './service/types.ts';
export type * from './transactions/types.ts';

type Awaitable<T> = T | Promise<T>;

// ---------------------------------------------------------------------------------------------
// Ports the distribution passes in. No kernel code calls Date.now, setTimeout or randomUUID.
export interface Clock {
  readonly now: () => number;
  readonly sleep: (durationMs: number, signal: AbortSignal) => Promise<void>;
}

export interface IDSource {
  readonly uuid: () => string;
  readonly bytes: (count: number) => Uint8Array;
}

// ---------------------------------------------------------------------------------------------
// Actors and presence. The kernel holds no roles.
export interface Actor {
  readonly id: string;
  readonly label: string;
}

export interface Presence {
  readonly transport: string;
  readonly evidence: JsonValue;
}

// ---------------------------------------------------------------------------------------------
// Impact, effects, descriptions.
export interface Impact {
  readonly changesData: boolean;
  readonly undoable: boolean;
  readonly destinations: readonly Destination[];
  readonly widensAccess: boolean;

  // The places its requests go to. Left out, https at each destination of kind 'host'. 'any' is a
  // sandbox that may contact any site, and gives the action no request of its own.
  readonly contacts?: readonly Contact[] | 'any';

  // What this one call does, out of the operation's declared effects and those another feature
  // declares on an operation of its own. Left out or empty, the call does everything the operation
  // declares.
  readonly effects?: readonly Effect[];

  // The things this one call uses, such as one connected account, which a rule can name.
  readonly uses?: readonly SubjectRef[];

  // What it costs, in the distribution's one currency, or null when no rate is known, so the rules
  // ask. Left out, it costs nothing.
  readonly price?: number | null;

  // A newer proposal about the same thing: when this action raises a question, the open question of
  // the same actor, in work of the same cause, about any of uses closes.
  readonly replacesOlder?: true;
}

export type Effect = `${string}.${string}`;

interface FieldEditFacts {
  readonly path: readonly (string | number)[];

  // Inputs that an edit of this field makes wrong, such as the HTML of a letter whose text changed.
  // The kernel takes them out of the edited input before the schema, the check and the rules see it.
  readonly clears?: readonly (readonly (string | number)[])[];
}

type FieldEdit =
  | (FieldEditFacts & { readonly kind: 'text' | 'time' | 'list' })
  | (FieldEditFacts & { readonly kind: 'schema'; readonly schema: Record<string, unknown> });

// A point on a picture, from 0 to 1 across and down, so it holds at any size.
interface PicturePoint {
  readonly x: number;
  readonly y: number;
}

// One line of a card: words, a form with no words of its own yet, HTML as it will look, or a
// stored file, which a client shows by its name and type. A forget of the file withdraws the
// question.
export type DescriptionField =
  | { readonly label: string; readonly value: string; readonly edit?: FieldEdit }
  | { readonly label: string; readonly edit: FieldEdit }
  | { readonly label: string; readonly html: string }
  | {
      readonly label: string;
      readonly file: SubjectRef;
      readonly point?: PicturePoint;

      // The file's name and type, which the kernel reads in when it lists the question; an
      // operation's own value is never kept.
      readonly facts?: FileFacts;
    };

export interface Description {
  readonly sentence: string;
  readonly fields: readonly DescriptionField[];

  // The words on the approve choice, such as 'Post'; 'Approve' when left out.
  readonly approveLabel?: string;
  readonly approvingChangesNothing?: true;

  // A value that changes when what the description was drawn from changes, such as a note's
  // version. It goes into the description's version, so an answer to an older drawing is stale,
  // and nobody is shown it.
  readonly basis?: string;
}

export interface Issue {
  readonly path: readonly (string | number)[];
  readonly message: string;

  // The schema library's code for the issue, such as invalid_type, when it gave one.
  readonly code?: string;

  // What the schema library found wrong, as values that hold nothing the call sent, so a surface
  // can word the issue itself: the type wanted, a limit and what it limits, or a string format.
  readonly expected?: string;
  readonly origin?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly inclusive?: boolean;
  readonly format?: string;
  readonly divisor?: number;

  // The issues of each branch of a union that no branch matched, in the union's order.
  readonly branches?: readonly (readonly Issue[])[];
}

// One thing wrong with a call's input, as a check returns it.
export interface InvalidInput {
  readonly kind: 'invalid';
  readonly path: Issue['path'];
  readonly message: string;
}

export type Applied<Output, Refusal> =
  | { readonly kind: 'done'; readonly value: Output }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

// What tx.send returns, and what an apply that sends must return: its result comes only from the
// send's record, so the caller gets no value until the service answers.
interface Sending {
  readonly kind: 'sending';
  readonly sendID: SendID;
}

export type ActionID = string & { readonly __action: true };

export type SendID = string & { readonly __send: true };

export type QuestionID = string & { readonly __question: true };

export interface NoIntent {
  readonly kind: 'no-intent';
}

export interface Hold {
  readonly subject: SubjectRef;

  // Who holds it and why, as <feature>.<reason>.
  readonly reason: string;
  readonly sinceMs: number;
}

export interface CauseStopped {
  readonly withdrawnQuestions: number;
  readonly abandonedSends: number;
  readonly revokedCapabilities: number;
}

// ---------------------------------------------------------------------------------------------
// Every transaction a feature sees is typed by its scope, so another feature's table, event kind
// or subject type is a compile error.
export interface Scope {
  readonly name: string;
  readonly tables: object;
  readonly subjects: `${string}.${string}`;
}

type ScopeTables<S extends Scope> = Extract<
  S['tables'],
  { readonly [K in keyof S['tables']]: object }
>;

export interface AnyScope extends Scope {
  // oxlint-disable-next-line typescript/no-explicit-any -- tables differ per feature, and Kysely's tables are invariant
  readonly tables: any;
}

export interface ReadTx<S extends Scope> {
  readonly db: ReadDb<S['tables']>;
  readonly readPayload: (eventID: EventID) => Promise<PayloadOpened>;

  // What readPayload gives for each ID, under that ID, in a few statements for the whole batch. It
  // throws, and opens nothing, when readPayload would throw for any of them.
  readonly readPayloads: (
    eventIDs: readonly EventID[],
  ) => Promise<ReadonlyMap<EventID, PayloadOpened>>;
  readonly readAttachment: (eventID: EventID, attachmentID: string) => Promise<AttachmentOpened>;

  // Whether every event of the subject is erased. With afterSeq, only when one of them was erased after
  // that seq, so a caller can tell what it read since from what was already forgotten.
  readonly readIsErased: (subject: SubjectRef, afterSeq?: number) => Promise<boolean>;

  // The seq of the log's newest event, which a caller takes before a read to ask what was erased since.
  readonly readHeadSeq: () => Promise<number>;

  // The seq of the last forget of anything, or 0 when nothing was ever forgotten. An expiry or a drop
  // doesn't move it.
  readonly readLastForgetSeq: () => Promise<number>;

  // Those of this feature's own events whose words went because a result they quote grew too old, and
  // not because someone forgot it.
  readonly readExpired: (eventIDs: readonly EventID[]) => Promise<ReadonlySet<EventID>>;

  // Whether the log holds the subject, so an operation can refuse an ID that names nothing.
  readonly readSubjectState: (subject: SubjectRef) => Promise<SubjectState>;
  readonly nowMs: number;

  // A keyed hex digest of the text, the same for the same text under this host's key ring.
  readonly fingerprint: (value: string) => string;

  // Bytes derived from one of this feature's own events, such as search vectors. Another owner's
  // event throws.
  readonly derived: Pick<DerivedAttachments, 'read'>;

  // Pass it to another feature's read port, which reads in this same transaction.
  readonly wired: WiredRead;

  // The open questions on actions whose cause names the subject, oldest first, each with when a
  // client first showed its card, or null. The subject is one of this feature's own, or one in the
  // cause of the action that reads.
  readonly readOpenQuestions: (
    cause: SubjectRef,
  ) => Promise<readonly (Question & { readonly seenAtMs: number | null })[]>;

  // The newest actions of one of this feature's own operations first, at most limit of them, each
  // with what its record holds. Another owner's operation throws.
  readonly readOwnActions: ReadOwnActions;

  // The holds on all of nixie and those on this feature's own subjects, oldest first, no others.
  readonly readHolds: () => Promise<readonly StoreHold[]>;

  // Whether work of the cause may go on, for any owner's subjects: a stop and a hold keep no words
  // in the answer, and work runs in causes that other owners' subjects name.
  readonly readCauseState: (cause: readonly SubjectRef[]) => Promise<CauseState>;

  // The holds on work of the cause that were lifted after afterMs, the earliest first, for any
  // owner's subjects.
  readonly readPastHolds: (
    cause: readonly SubjectRef[],
    afterMs: number,
  ) => Promise<readonly PastHold[]>;
}

export interface CauseState {
  // The first subject of the cause that was stopped, or null while every one still runs.
  readonly stopped: SubjectRef | null;

  // The hold that keeps the work: all for one on all of nixie, such as a pause or a restore, cause
  // for one on a subject of the cause, which reads first. Null while nothing holds the work, or a
  // pause of all of nixie alone would, once a subject of the cause was let through it.
  readonly held: {
    readonly subject: SubjectRef;
    readonly scope: 'all' | 'cause';
  } | null;
}

export interface WriteTx<S extends Scope> extends ReadTx<S> {
  readonly append: (
    event: NewEvent & {
      readonly kind: `${S['name']}.${string}`;
      readonly subject: { readonly type: S['subjects']; readonly id: string };
    },
  ) => Promise<EventEnvelope>;
  readonly newID: () => string;
  readonly newSubject: <const Type extends S['subjects']>(
    type: Type,
  ) => { readonly type: Type; readonly id: SubjectID<Type> };
  readonly afterCommit: (hook: () => void) => void;
  readonly wired: WiredTx;
  readonly derived: DerivedAttachments;

  // Erases the subject's events, each event that copies or quotes it and each event a copy came from,
  // then the same for each action whose result came from any of them. It counts no action as undone.
  readonly forget: (subject: OwnSubject<S>) => Promise<ForgetResult>;

  // Erases the words of the subject's own events to save room, and returns how many events lost
  // theirs. No forget: results, copies and quotes stay, no work is cut off, the subject still reads
  // as present, and a later forget still finds what read it.
  readonly dropWords: (subject: OwnSubject<S>) => Promise<number>;

  // Stops the cause: withdraws its open questions, abandons its sends that haven't started, and
  // revokes every capability in it.
  readonly stopCause: (cause: OwnSubject<S>) => Promise<CauseStopped>;

  // Holds the subject's work until every hold on it is released: no first attempt of a send, and an
  // approval waits. What has begun ends on its own. The reason names this hold, so two reasons are
  // two holds. A send or an approval of an action that uses the subject waits too.
  readonly hold: (subject: OwnSubject<S>, reason: string) => Promise<void>;
  readonly release: (subject: OwnSubject<S>, reason: string) => Promise<void>;

  // Withdraws each open question whose action uses the subject, because it changed and what the
  // card shows no longer holds. It returns how many it withdrew.
  readonly withdrawQuestions: (subject: OwnSubject<S>) => Promise<number>;
}

export interface ApplyTx<S extends Scope, Intent> extends WriteTx<S> {
  readonly action: {
    readonly id: ActionID;
    readonly actor: Actor;
    readonly cause: readonly SubjectRef[];
    readonly askedAtMs: number;
    readonly appliedAtMs: number;
    readonly widensAccess: boolean;

    // The log seq of the action's own start, the same when it applies after an answer, so a
    // feature can order a change made while the action waited, even within one millisecond.
    readonly startedSeq: number;
  };
  readonly send: [Intent] extends [NoIntent] ? undefined : (intent: Intent) => Sending;
}

// ---------------------------------------------------------------------------------------------
// Sends, whose contract the kernel keeps beside the sends it runs.
export type {
  AttemptContext,
  DestinationRuling,
  FinalOutcome,
  Outcome,
  ProbeContext,
  ProbeResult,
  RetryRule,
  SendTimes,
  UnknownReason,
  WhenUnknown,
} from './sends/types.ts';

// ---------------------------------------------------------------------------------------------
// Who acts, and the subjects that led to it.
export interface ActionOrigin {
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
}

interface CheckTx<S extends Scope> extends ReadTx<S> {
  readonly action: ActionOrigin;
}

export interface PrepareContext<S extends Scope> {
  readonly action: ActionOrigin;
  readonly signal: AbortSignal;
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;
}

interface OperationFields<
  S extends Scope,
  Input,
  Output,
  Refusal = never,
  Prepared = undefined,
  Intent = NoIntent,
  Sent = unknown,
> {
  readonly description: string;
  readonly toolName?: string;
  readonly input: z.ZodType<Input>;

  // The top-level input fields that hold content, such as a message's text, which a rule must not
  // read. Leave it out and the policy treats every field as content.
  readonly content?: readonly (keyof Input & string)[];
  readonly output: z.ZodType<Output>;
  readonly refusal?: z.ZodType<Refusal>;

  // The sentence a client shows the user for a refusal. The model never reads it.
  readonly describeRefusal?: DescribeRefusal<Refusal>;

  // Says whether this call can work, from its input and the store, before the policy is asked, so
  // nobody is asked to approve a call that can't. It runs once when the call is made, and again only
  // on an input the user edited. Apply still refuses for what changed while a question waited.
  readonly check?: (
    input: Input,
    tx: CheckTx<S>,
  ) => Awaitable<
    | InvalidInput
    | readonly InvalidInput[]
    | { readonly kind: 'refused'; readonly refusal: Refusal }
    | undefined
  >;
  readonly impact: (input: Input, tx: CheckTx<S>) => Awaitable<Impact>;
  readonly effects?: readonly Effect[];
  readonly describe: (input: Input, tx: ReadTx<S>) => Awaitable<Description>;
  readonly expiresAtMs?: (input: Input, tx: ReadTx<S>) => Awaitable<number | null>;
  readonly prepare?: (input: Input, context: PrepareContext<S>) => Promise<Prepared>;
  readonly apply: (
    tx: ApplyTx<S, Intent>,
    input: Input,
    prepared: Prepared,
  ) => Awaitable<Applied<Output, Refusal> | Sending>;
  readonly send?: Send<S, Intent, Sent, Output, Refusal>;

  // The subjects a result derives from, which a forget of any of them follows. Each must be one the
  // action read or wrote; by default it is all of them.
  readonly sources?: (output: Output, reads: readonly SubjectRef[]) => readonly SubjectRef[];

  // Fields the kernel stores only as a keyed digest, the same digest WriteTx.fingerprint gives, so
  // the log never keeps a token or a code. A script cannot call an operation with secret output.
  readonly secret?: {
    readonly input?: readonly (keyof Input & string)[];
    readonly output?: readonly (Output extends unknown ? keyof Output & string : never)[];
  };

  // A private result is shown only to the actor who asked, never in a broad activity listing.
  readonly isPrivate?: (input: Input, output: Output) => boolean;
}

// An apply that takes a prepared value needs the prepare that makes it, or apply gets undefined.
type PrepareFor<S extends Scope, Input, Prepared> = undefined extends Prepared
  ? unknown
  : { readonly prepare: (input: Input, context: PrepareContext<S>) => Promise<Prepared> };

export type Operation<
  S extends Scope,
  Input,
  Output,
  Refusal = never,
  Prepared = undefined,
  Intent = NoIntent,
  Sent = unknown,
> = OperationFields<S, Input, Output, Refusal, Prepared, Intent, Sent> &
  PrepareFor<S, Input, Prepared>;

// An operation that never refuses has nothing to describe, and still fits the table of every
// operation, whose refusal is open.
type DescribeRefusal<Refusal> = [Refusal] extends [never] ? never : (refusal: Refusal) => string;

// oxlint-disable typescript/no-explicit-any -- the table holds operations of every shape, and infer leaves the other slots open
export type AnyOperation = Operation<any, any, any, any, any, any, any>;

export type InputOf<O> =
  O extends OperationFields<any, infer I, any, any, any, any, any> ? I : never;

export type OutputOf<O> =
  O extends OperationFields<any, any, infer Out, any, any, any, any> ? Out : never;

export type RefusalOf<O> =
  O extends OperationFields<any, any, any, infer R, any, any, any> ? R : never;

export type SentOf<O> =
  O extends OperationFields<any, any, any, any, any, any, infer Sent> ? Sent : never;

// oxlint-enable typescript/no-explicit-any

// ---------------------------------------------------------------------------------------------
interface OwnSubject<S extends Scope> {
  readonly type: S['subjects'];
  readonly id: string;
}

interface SubjectDecl {
  readonly shortIDPrefix: string;

  // The subject must be ended, and only its own feature can: a session, a code, a passkey. The
  // user's forget refuses it and names the feature.
  readonly neverForgotten?: true;
}

export type SubjectDecls = Readonly<Record<string, SubjectDecl>>;

export type SubjectTypes<
  Name extends string,
  Subjects extends SubjectDecls,
> = `${Name}.${keyof Subjects & string}`;

export interface Feature<S extends Scope = AnyScope, Ops extends OperationMap = OperationMap> {
  readonly [kitKey]: KitHandle<S>;
  readonly name: S['name'];
  readonly subjects: SubjectDecls;
  readonly projections: readonly Projection<ScopeTables<S>>[];
  readonly inMemory: readonly MemoryProjection[];
  readonly operations: Ops;
  readonly workers: readonly Worker<S>[];
  readonly uses: readonly ServiceUse<string, S>[];

  // The features it brings now, which come and go while nixie runs, or null for one that brings none.
  readonly features: (() => readonly Feature[]) | null;

  // Who may use what it brings, by the caller names of the capabilities table.
  readonly usableBy: readonly string[];
}

// A feature that brings others says who may use them, because nobody can name them before they come.
// The kernel asks for them each time it lists operations, so features must not throw, and must read
// only memory the feature fills from its own events.
type Brings =
  | { readonly features: () => readonly Feature[]; readonly usableBy: readonly string[] }
  | { readonly features?: undefined; readonly usableBy?: undefined };

export interface FeatureParts<S extends Scope, Ops> {
  readonly operations: Ops;
  readonly projections?: readonly Projection<ScopeTables<S>>[];
  readonly inMemory?: readonly MemoryProjection[];
  readonly workers?: readonly Worker<S>[];
}

export interface FeatureKit<S extends Scope, Uses = unknown> {
  readonly name: S['name'];
  readonly uses: Uses;
  readonly operation: <
    Input,
    Output,
    Refusal = never,
    Prepared = undefined,
    Intent = NoIntent,
    Sent = unknown,
  >(
    definition: Operation<S, Input, Output, Refusal, Prepared, Intent, Sent>,
  ) => Operation<S, Input, Output, Refusal, Prepared, Intent, Sent>;
  readonly projection: (projection: Projection<ScopeTables<S>>) => Projection<ScopeTables<S>>;
  readonly worker: (worker: Worker<S>) => Worker<S>;
  readonly feature: <const Ops extends Readonly<Record<`${S['name']}.${string}`, AnyOperation>>>(
    parts: FeatureParts<S, Ops> & Brings,
  ) => Feature<S, Ops>;
  readonly port: <Args extends readonly unknown[], R>(
    impl: (tx: WriteTx<S>, ...args: Args) => Promise<R | Declined<R>>,
  ) => WiredPort<Args, R>;
  readonly readPort: <Args extends readonly unknown[], R>(
    impl: (tx: ReadTx<S>, ...args: Args) => Promise<R>,
  ) => WiredReadPort<Args, R>;
  readonly policy: (impl: (input: PolicyInput, tx: PolicyTx<S>) => Promise<Ruling>) => Policy;
}

// The policy's own transaction. No other transaction reads a short ID: a rule names a used thing by
// the short ID you see, while a feature sees only full IDs.
interface PolicyTx<S extends Scope> extends ReadTx<S> {
  readonly readShortID: (subject: SubjectRef) => Promise<string | null>;
}

export interface KitBinding<S extends Scope> {
  readonly runPort: <R>(
    wired: WiredTx,
    work: (tx: WriteTx<S>) => Promise<R | Declined<R>>,
  ) => Promise<R>;
  readonly enterRead: (wired: WiredRead) => ReadTx<S>;
  readonly enterPolicy: (wired: WiredRead) => PolicyTx<S>;
}

export type WiredPort<Args extends readonly unknown[], R> = (
  tx: WiredTx,
  ...args: Args
) => Promise<R>;

export type WiredReadPort<Args extends readonly unknown[], R> = (
  tx: WiredRead,
  ...args: Args
) => Promise<R>;
