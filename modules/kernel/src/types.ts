// The kernel's public types. Every hook that runs inside a write transaction is async (Kysely).
// Inside one, await only database work on that transaction.
import type { z } from 'zod';
import type { SubjectID } from './authoring/field.ts';
import type {
  DerivedAttachments,
  EventEnvelope,
  EventID,
  JsonObject,
  JsonValue,
  MemoryProjection,
  NewEvent,
  Projection,
  ReadDb,
  SubjectRef,
  SubjectState,
} from './core-tier/types.ts';
import type { Declined } from './feature-kit/declined.ts';
import type { KitHandle, kitKey } from './feature-kit/kit-key.ts';
import type { wiredKey } from './feature-kit/wired-key.ts';
import type { OperationMap, Policy, PolicyInput, Ruling } from './host/types.ts';
import type { Worker } from './host/workers/types.ts';
import type { ServiceUse } from './service/types.ts';

export type * from './host/types.ts';
export type * from './host/workers/types.ts';
export type * from './service/types.ts';

export type Awaitable<T> = T | Promise<T>;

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
export interface Destination {
  readonly kind: string;
  readonly id: string;
}

export interface Impact {
  readonly changesData: boolean;
  readonly undoable: boolean;
  readonly destinations: readonly Destination[];
  readonly widensAccess: boolean;

  // What this one call does, out of the operation's declared effects and any the owners of the
  // things it uses gave. Left out, the call counts as doing everything the operation declares.
  readonly effects?: readonly Effect[];

  // The things this action uses, such as one connected account, which a rule can name.
  readonly uses?: readonly SubjectRef[];

  // What it costs, in the one currency the distribution set, or null when no rate is known, so the
  // rules ask. Left out, it costs nothing.
  readonly price?: number | null;

  // A newer proposal for the same thing: an open question that uses any of uses closes when this
  // action raises its own.
  readonly replacesOlder?: true;
}

export type Effect = `${string}.${string}`;

interface FieldEditFacts {
  readonly path: readonly (string | number)[];

  // Inputs that an edit of this field makes wrong, such as the HTML of a mail whose text changed. The
  // kernel takes them out of the edited input.
  readonly clears?: readonly (readonly (string | number)[])[];
}

export type FieldEdit =
  | (FieldEditFacts & { readonly kind: 'text' | 'time' | 'list' })
  | (FieldEditFacts & { readonly kind: 'schema'; readonly schema: Record<string, unknown> });

// A point on a picture, from 0 to 1 across and down, so it holds at any size.
export interface PicturePoint {
  readonly x: number;
  readonly y: number;
}

// One line of a card: words, HTML as it will look, or a stored file, which a client shows as a
// picture or a download. A forget of the file withdraws the question.
export type DescriptionField =
  | { readonly label: string; readonly value: string; readonly edit?: FieldEdit }
  | { readonly label: string; readonly html: string }
  | { readonly label: string; readonly file: SubjectRef; readonly point?: PicturePoint };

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
}

// One issue a check found, as invalid() builds it.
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
export interface Sending {
  readonly kind: 'sending';
  readonly sendID: SendID;
}

export type ActionID = string & { readonly __action: true };

export type SendID = string & { readonly __send: true };

export type QuestionID = string & { readonly __question: true };

export interface ForgetResult {
  readonly erasedEvents: number;
  readonly erasedResults: number;
  readonly withdrawnQuestions: number;
  readonly abandonedSends: number;
}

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

export interface WiredTx {
  readonly [wiredKey]: 'write';
}

export interface WiredRead {
  readonly [wiredKey]: 'read' | 'write';
}

export type PayloadOpened =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export type AttachmentOpened =
  | { readonly kind: 'present'; readonly bytes: Uint8Array }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export interface ReadTx<S extends Scope> {
  readonly db: ReadDb<S['tables']>;
  readonly readPayload: (eventID: EventID) => Promise<PayloadOpened>;

  // What readPayload gives for each ID, under that ID, in a few statements for the whole batch. It
  // throws, and opens nothing, when readPayload would throw for any of them.
  readonly readPayloads: (
    eventIDs: readonly EventID[],
  ) => Promise<ReadonlyMap<EventID, PayloadOpened>>;
  readonly readAttachment: (eventID: EventID, attachmentID: string) => Promise<AttachmentOpened>;

  // Whether the log holds the subject, so an operation can refuse an ID that names nothing.
  readonly readSubjectState: (subject: SubjectRef) => Promise<SubjectState>;
  readonly nowMs: number;

  // Bytes derived from one of this feature's own events, such as search vectors. Another owner's
  // event throws.
  readonly derived: Pick<DerivedAttachments, 'read'>;

  // Pass it to another feature's read port, which reads in this same transaction.
  readonly wired: WiredRead;

  // How many questions are open on actions whose cause names the subject or that use it. The subject
  // must be one of this feature's own.
  readonly readOpenQuestionCount: (cause: SubjectRef) => Promise<number>;

  // What keeps work of these subjects from going on, a pause of all of nixie included. Pass the
  // subjects the work belongs to, as its actions' cause names them.
  readonly readHolds: (subjects: readonly SubjectRef[]) => Promise<readonly Hold[]>;
}

export interface WriteTx<S extends Scope> extends ReadTx<S> {
  readonly append: (
    event: NewEvent & {
      readonly kind: `${S['name']}.${string}`;
      readonly subject: { readonly type: S['subjects']; readonly id: string };
    },
  ) => Promise<EventEnvelope>;
  readonly newID: () => string;

  // A keyed hex digest of the text, the same for the same text under this host's key ring.
  readonly fingerprint: (value: string) => string;
  readonly newSubject: <const Type extends S['subjects']>(
    type: Type,
  ) => { readonly type: Type; readonly id: SubjectID<Type> };
  readonly afterCommit: (hook: () => void) => void;
  readonly wired: WiredTx;
  readonly derived: DerivedAttachments;

  // Erases the subject's events, each event that copies it and each event a copy came from, and
  // the records of actions whose results came from any of them. It counts no action as undone.
  readonly forget: (subject: OwnSubject<S>) => Promise<ForgetResult>;

  // Holds the subject's work until every hold on it is released: no new step, no first attempt of a
  // send, and an approval waits. What has begun ends on its own. The reason names this hold, so two
  // reasons are two holds. A send that uses the subject waits too.
  readonly hold: (subject: OwnSubject<S>, reason: string) => Promise<void>;
  readonly release: (subject: OwnSubject<S>, reason: string) => Promise<void>;

  // Stops the cause: withdraws its open questions, abandons its sends that haven't started, and
  // revokes every capability in it.
  readonly stopCause: (cause: OwnSubject<S>) => Promise<CauseStopped>;

  // Withdraws each open question whose action uses the subject, because it changed and what the
  // card shows no longer holds. It returns how many it withdrew.
  readonly withdrawQuestions: (subject: OwnSubject<S>) => Promise<number>;
}

// Who acts, and the subjects that led to it.
export interface ActionOrigin {
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
}

export interface CheckTx<S extends Scope> extends ReadTx<S> {
  readonly action: ActionOrigin;
}

export interface ApplyTx<S extends Scope, Intent> extends WriteTx<S> {
  readonly action: {
    readonly id: ActionID;
    readonly actor: Actor;
    readonly cause: readonly SubjectRef[];
    readonly askedAtMs: number;
    readonly appliedAtMs: number;

    // What the action's impact said, so a port that widens access can refuse one that hid it.
    readonly widensAccess: boolean;

    // The log seq of the action's own start, the same when it applies after an answer, so a
    // feature can order a change made while the action waited, even within one millisecond.
    readonly startedSeq: number;
  };
  readonly send: [Intent] extends [NoIntent] ? undefined : (intent: Intent) => Sending;
}

// ---------------------------------------------------------------------------------------------
// Sends. The kernel owns intent, attempts, outcome, unknown, the start sweep and the outbox.
export type RetryRule =
  | { readonly kind: 'never' }
  | { readonly kind: 'with-key'; readonly windowMs: number }
  | { readonly kind: 'repeatable' };

// When the action queued the send, and when its latest attempt began, or null when none did.
export interface SendTimes {
  readonly queuedAtMs: number;
  readonly startedAtMs: number | null;
}

export interface AttemptContext<S extends Scope = AnyScope> {
  // Who asked for the send, and what led to it.
  readonly action: ActionOrigin;
  readonly key: string;
  readonly attempt: number;
  readonly times: SendTimes;

  // What the user filled in when the attempt before asked for it, by each edit's path. null when none
  // asked. Check it as you would any input.
  readonly given: JsonObject | null;
  readonly signal: AbortSignal;

  // Reads the feature's own tables, such as a stored secret, each call in its own short read
  // transaction. Read before the request, never across it: a read after the attempt ends is refused.
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;

  // Keeps a note in the feature's own tables while the attempt is out, such as that it is about to
  // pay, so a probe after a crash can tell whether it got that far. Wait for it before you go on.
  readonly write: <T>(work: (tx: WriteTx<S>) => Promise<T>) => Promise<T>;

  // Asks the policy about a place the attempt found, such as where a redirect leads, and records the
  // ruling. An approval of the action never covers it. Contact the place only on an allow. On a deny,
  // refuse with the reason. On an ask, refuse with the place, so the caller asks in a new action.
  readonly checkDestination: (destination: Destination) => Promise<DestinationRuling>;
}

// A probe looks only where the attempt went, and changes nothing.
export type ProbeContext<S extends Scope = AnyScope> = Omit<
  AttemptContext<S>,
  'checkDestination' | 'given' | 'write'
>;

export interface DestinationRuling {
  readonly kind: 'allow' | 'ask' | 'deny';
  readonly reason: string;
}

export type Outcome<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent | null; readonly confirmedBy: string | null }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'unknown'; readonly attempts: number }
  | { readonly kind: 'abandoned'; readonly by: 'owner' | 'forget' | 'ruling' | 'stop' };

export type FinalOutcome<Sent> = Exclude<Outcome<Sent>, { kind: 'unknown' }>;

export type ProbeResult<Sent> =
  | { readonly kind: 'landed'; readonly sent: Sent | null }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unknown' };

export interface Send<S extends Scope, Intent, Sent, Output = unknown, Refusal = unknown> {
  // The kernel stores the parsed intent and parses it again before each attempt, so the schema
  // must not transform the intent.
  readonly intent: z.ZodType<Intent>;
  readonly attempt: (intent: Intent, context: AttemptContext<S>) => Promise<Sent>;
  readonly probe?: (intent: Intent, context: ProbeContext<S>) => Promise<ProbeResult<Sent>>;
  readonly retry: RetryRule;

  // How long after an attempt began the service may take to show what it did, so a probe that finds
  // nothing before then isn't believed. A minute when left out.
  readonly settlesWithinMs?: number;

  // How long a caller waits for the answer before it hears that the answer comes later. Left out, a
  // caller doesn't wait unless it asks to.
  readonly waitMs?: number;

  // Writes what came of the send, in the transaction that ends it. For a send that was done, what it
  // returns becomes the action's result, held to the operation's output and refusal schemas.
  readonly record: (
    tx: WriteTx<S>,
    intent: Intent,
    outcome: FinalOutcome<Sent>,
    times: SendTimes,
  ) => Promise<Applied<Output, Refusal> | void>;
}

// ---------------------------------------------------------------------------------------------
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
  readonly impact: (input: Input, tx: ReadTx<S>) => Awaitable<Impact>;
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
export interface OwnSubject<S extends Scope> {
  readonly type: S['subjects'];
  readonly id: string;
}

export interface SubjectDecl {
  // One letter, and no two subjects of a host share one. Leave it out for a subject that nobody names,
  // such as a feature's settings: it then gets no short ID.
  readonly shortIDPrefix?: string;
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

  // What this feature uses of each service the distribution turns on. Start refuses a use whose
  // service is not in the plan.
  readonly uses: readonly ServiceUse<string, S>[];

  // The features it brings now, which come and go while nixie runs, or null for one that brings none.
  readonly features: (() => readonly AnyFeature[]) | null;

  // Who may use what it brings, by the names the capabilities table uses.
  readonly usableBy: readonly string[];
}

export type AnyFeature = Feature;

// A feature that brings others says who may use them, because the table can't name what isn't there yet.
export type Brings =
  | { readonly features: () => readonly AnyFeature[]; readonly usableBy: readonly string[] }
  | { readonly features?: undefined; readonly usableBy?: undefined };

export interface FeatureParts<S extends Scope, Ops> {
  readonly operations: Ops;
  readonly projections?: readonly Projection<ScopeTables<S>>[];
  readonly inMemory?: readonly MemoryProjection[];
  readonly workers?: readonly Worker<S>[];
}

export type NamedUses<S extends Scope> = Readonly<Record<string, ServiceUse<string, S>>>;

export interface FeatureKit<S extends Scope, Uses = unknown> {
  // Each service the definition names, ready to call once the feature runs in a host.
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
  readonly policy: (impl: (input: PolicyInput, tx: ReadTx<S>) => Promise<Ruling>) => Policy;
}

export interface KitBinding<S extends Scope> {
  readonly runPort: <R>(
    wired: WiredTx,
    work: (tx: WriteTx<S>) => Promise<R | Declined<R>>,
  ) => Promise<R>;
  readonly enterRead: (wired: WiredRead) => ReadTx<S>;
}

export type WiredPort<Args extends readonly unknown[], R> = (
  tx: WiredTx,
  ...args: Args
) => Promise<R>;

export type WiredReadPort<Args extends readonly unknown[], R> = (
  tx: WiredRead,
  ...args: Args
) => Promise<R>;
