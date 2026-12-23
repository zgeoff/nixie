// The seams between the kernel's areas. Each area's builder implements its interface in its own
// folder (act/, questions/, notices/, sends/); start wires them together. Internal to the package.
import type { Transaction } from 'kysely';
import type { ActsInFlight } from './act/create-acts-in-flight.ts';
import type { CauseGrants } from './act/create-cause-grants.ts';
import type { PreparesInFlight } from './act/create-prepares-in-flight.ts';
import type { readActionFacts } from './act/read-action-facts.ts';
import type { ActionView, ActionsRequest, ReadActions, WaitMarks } from './act/types.ts';
import type {
  EventEnvelope,
  EventLog,
  NewEvent,
  Owner,
  ReadTransaction,
  Store,
  SubjectRef,
  WriteTransaction,
} from './core-tier/types.ts';
import type { FailureRecorder } from './failures/create-failure-recorder.ts';
import type { StoreHold } from './holds/types.ts';
import type { HoldChange } from './holds/write-hold.ts';
import type { PassNetwork } from './network/types.ts';
import type { FoundPlace } from './places/parse-found-place.ts';
import type { Asker } from './questions/decisions/is-replaced-by.ts';
import type { ClosedQuestion } from './questions/read-closed.ts';
import type { PutOff } from './questions/read-later.ts';
import type {
  Claim,
  ClaimRequest,
  OpenQuestions,
  QuestionDraft,
  QuestionRow,
  QuestionsAbout,
} from './questions/types.ts';
import type { WithdrawnAsked } from './questions/withdraw-asked.ts';
import type { RefusedPlaces } from './reach/create-refused-places.ts';
import type { KernelSubjectType, KernelTables } from './schema/kernel-tables.ts';
import type { Sends } from './sends/types.ts';
import type {
  ActionCheck,
  ActionID,
  ActionResult,
  Actor,
  Answer,
  AnswerResult,
  AnsweredAction,
  AnsweredAsk,
  AnyOperation,
  AnyScope,
  Applied,
  CauseStopped,
  Clock,
  Description,
  Destination,
  Edit,
  Effect,
  Feature,
  FileFacts,
  ForgetResult,
  Hold,
  HostPlan,
  IDSource,
  Impact,
  Issue,
  JudgedImpact,
  KernelScope,
  LeftOut,
  Log,
  Outbox,
  Policy,
  Presence,
  Question,
  QuestionID,
  QuestionsFilter,
  ReadTx,
  Ruling,
  Service,
  UserEdit,
  WiredPort,
  WiredRead,
  WiredTx,
  WithdrawnBy,
  WriteTx,
} from './types.ts';

export type KernelEventDraft = NewEvent & {
  readonly kind: `kernel.${string}`;
  readonly subject: { readonly type: KernelSubjectType; readonly id: string };
};

export interface KernelWriteTx {
  readonly tx: WriteTransaction;
  readonly db: Transaction<KernelTables>;
  readonly nowMs: number;
  readonly append: (event: KernelEventDraft) => Promise<EventEnvelope>;
  readonly newID: () => string;
  readonly afterCommit: (hook: () => void) => void;
  readonly wired: WiredTx;

  // Wires a savepoint's handle, so a port called inside the savepoint writes through it.
  readonly wire: (tx: WriteTransaction) => WiredTx;

  // Cuts every known secret out of the text, before a caller reads it or the log keeps it.
  readonly scrubText: (text: string) => string;
}

export interface KernelReadTx {
  readonly tx: ReadTransaction;
  readonly db: Transaction<KernelTables>;
  readonly nowMs: number;
}

export interface FeatureTxScope {
  readonly feature: string;
  readonly owner: Owner<AnyScope['tables']>;
  readonly log: EventLog;
  readonly ids: IDSource;
  readonly actorID: string;
  readonly nowMs: number;
  readonly shortIDPrefixes: ReadonlyMap<string, string>;

  // The subjects whose payloads an action read, and those it appended to; null outside an action.
  readonly reads: SubjectRef[] | null;
  readonly writes: SubjectRef[] | null;

  // Notes an event that the scope appends, so one of a kind its port names passes in a read.
  readonly markAppended: (eventID: string, kind: string) => void;
  readonly wire: (tx: WriteTransaction) => WiredTx;
  readonly wireRead: (tx: ReadTransaction) => WiredRead;
  readonly fingerprint: (purpose: string, bytes: Uint8Array) => Uint8Array;
  readonly forget: (tx: WriteTransaction, subject: SubjectRef) => Promise<ForgetResult>;
  readonly dropWords: (tx: WriteTransaction, subject: SubjectRef) => Promise<number>;

  // The cause of the action the transaction runs for, or empty outside an action.
  readonly cause: readonly SubjectRef[];
  readonly readOpenQuestions: (
    tx: ReadTransaction,
    about: QuestionsAbout,
  ) => Promise<OpenQuestions>;
  readonly readActions: (tx: ReadTransaction, request: ActionsRequest) => Promise<ReadActions>;
  readonly stopCause: (tx: WriteTransaction, cause: SubjectRef) => Promise<CauseStopped>;
  readonly withdrawQuestions: (tx: WriteTransaction, subject: SubjectRef) => Promise<number>;
  readonly writeHold: (tx: WriteTransaction, change: HoldChange) => Promise<void>;
  readonly readHolds: (tx: ReadTransaction) => Promise<readonly StoreHold[]>;
}

export interface ForgetRequest {
  readonly subject: SubjectRef;
  readonly actorID: string;
  readonly atMs: number;

  // The action whose apply forgets, which the forget leaves to finish; null outside an action.
  readonly actionID: ActionID | null;
}

export interface InstalledOperation {
  readonly name: string;
  readonly feature: string;

  // One line that says what the feature is, or null.
  readonly about: string | null;
  readonly operation: AnyOperation;
  readonly effects: readonly Effect[];

  // Runs in apply's place after the action's rulings commit, outside any transaction; null runs
  // apply as usual. Only a kernel operation has one.
  readonly outside: OutsideApply | null;

  // Stands in for the operation's impact; only a kernel operation has one.
  readonly kernelImpact: KernelImpact | null;

  // Reads what the input of a kernel operation repeats, so a forget of that takes the input too.
  readonly readQuoted?: ReadQuoted;

  // False for an operation whose result the log keeps as its kind alone, such as a live view.
  readonly storesResult: boolean;

  // True for a kernel operation whose only change records what the user looked at, such as a card
  // they saw. Inspection leaves it out of activity like a read.
  readonly isLook?: true;

  // The feature that brings the one this operation belongs to, so it can come and go while nixie
  // runs; null for one that is there from the start.
  readonly broughtBy: string | null;
}

// Every operation there is now. A brought one is there from the commit that brings it.
export interface InstalledOperations {
  readonly get: (name: string) => InstalledOperation | undefined;
  readonly values: () => readonly InstalledOperation[];

  // The operations of the features that one feature brings, in the order it lists them.
  readonly listBrought: (by: string) => readonly InstalledOperation[];

  // What a feature brought that nixie can't take, with the reason to tell the user.
  readonly listLeftOut: () => readonly LeftOut[];

  // The feature whose brought operations an entry of a reach stands for, or null for an operation's
  // own name.
  readonly findBringer: (name: string) => string | null;

  // Whether this start has the feature, its operations or not. A brought feature isn't one of them.
  readonly hasFeature: (name: string) => boolean;
}

export type OutsideApply = (value: unknown, action: OutsideAction) => Promise<OutsideResult>;

export interface OutsideResult {
  readonly applied: Applied<unknown, unknown>;

  // The subjects the result derives from, such as the question and the action it answered.
  readonly sources: readonly SubjectRef[];

  // The work was refused in a way that better evidence may lift, so the caller may ask again under
  // the same key.
  readonly canRetry?: true;
}

// An impact read through the kernel's own tables, for an operation whose impact is that of
// another action, such as an answer that runs the action it approves.
// It adds each subject that the other action's impact reads to reads.
type KernelImpact = (
  ktx: KernelReadTx,
  value: unknown,
  reads: SubjectRef[],
) => Promise<BorrowedImpact>;

export type ReadQuoted = (ktx: KernelReadTx, value: unknown) => Promise<readonly SubjectRef[]>;

export interface BorrowedImpact {
  readonly impact: Impact;

  // The action whose impact it is, or null when nothing is borrowed.
  readonly answers: AnsweredAction | null;
}

export type CheckAgain = (ktx: KernelWriteTx) => Promise<void>;

export interface OutsideAction {
  // Asks the policy about this action again inside a write of its work, and throws when it no longer
  // allows it, so that write changes nothing.
  readonly checkAgain: CheckAgain;
  readonly presence: Presence | null;
  readonly id: ActionID;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly signal: AbortSignal;
}

// One kernel operation, named kernel.<action>. The policy judges it like any other operation, and
// its rulings are recorded the same way.
export interface KernelOperationEntry {
  readonly operation: AnyOperation;

  // For work that opens its own transactions, such as answering a question, which storage refuses
  // inside apply's transaction. The policy's ask settles such an action denied, because a question
  // about an answer would need an answer of its own.
  readonly outside: OutsideApply | null;
  readonly impact: KernelImpact | null;
  readonly readQuoted?: ReadQuoted;

  // False keeps only the result's kind, for a view the client reads live.
  readonly storesResult?: false;
  readonly isLook?: true;
}

// What a kernel operation reaches: the kernel's areas, and a kernel transaction over the store
// transaction its apply runs in.
export interface KernelOpsKit {
  readonly context: KernelContext;
  readonly parts: KernelParts;
  readonly enter: (tx: WriteTx<KernelScope>) => KernelWriteTx;
  readonly enterRead: (tx: ReadTx<KernelScope>) => KernelReadTx;

  // A feature's read transaction over the same store transaction, such as the feature of the
  // action an answer approves.
  readonly featureRead: (
    ktx: KernelReadTx,
    feature: string,
    reads: SubjectRef[],
  ) => ReadTx<AnyScope>;
}

// A service's check of every input, under the service's key, so a failure names the service.
interface InputCheck {
  readonly service: string;
  readonly check: NonNullable<Service['checkInput']>;
}

export interface KernelContext {
  readonly store: Store;
  readonly log: EventLog;

  // The distribution's log of lines, beside the log of events above.
  readonly writeLine: Log;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly policy: Policy;
  readonly policyTimeoutMs: number;

  // How long the log keeps what each action returned, or null to keep it until a forget.
  readonly resultsKeptMs: number | null;
  readonly scrubText: (text: string) => string;

  // What becomes of a send that can't be settled, for one whose operation doesn't say.
  readonly whenUnknown: HostPlan<readonly Feature[]>['whenUnknown'];
  readonly fingerprint: (purpose: string, bytes: Uint8Array) => Uint8Array;
  readonly operations: InstalledOperations;

  // The subject types that only their own feature can end.
  readonly neverForgotten: ReadonlySet<string>;

  // What the services ask of every input, before the operation's own check.
  readonly inputChecks: readonly InputCheck[];
  readonly outbox: Outbox;

  // The way out of nixie, which every request shows a pass, or null when no work reaches anything.
  readonly network: PassNetwork | null;

  // The places that the rules keep background work from now.
  readonly refusedPlaces: RefusedPlaces;

  // The user's actor ID.
  readonly you: string;

  // Hears each answer to a card the rules raised, or null when the distribution has nothing to tell.
  readonly onAnswered: WiredPort<[AnsweredAsk], void> | null;

  // The name and type of a file a card shows, or null when the distribution reads none.
  readonly readFileFacts: (ktx: KernelReadTx, file: SubjectRef) => Promise<FileFacts | null>;
  readonly signal: AbortSignal;
  readonly grants: CauseGrants;

  // The log's head as nixie started, which tells an action that a crash cut from one that runs.
  readonly startedAt: { seq: number };

  // Whether a hold stands on all of nixie, as the last commit left it, for the workers to ask before
  // each round. Only one process holds the store, so memory can't fall behind it.
  readonly allHeld: { isHeld: boolean };

  // The ID of the copy the store was restored from, until the user resumes nixie, or null.
  readonly restored: { copyID: string | null };
  readonly prepares: PreparesInFlight;
  readonly acts: ActsInFlight;

  readonly failures: FailureRecorder;
  readonly write: <T>(work: (ktx: KernelWriteTx) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (ktx: KernelReadTx) => Promise<T>) => Promise<T>;
}

export type KernelParts = () => {
  readonly actions: Actions;
  readonly questions: Questions;
  readonly sends: Sends;
  readonly notices: Notices;
};

// ---------------------------------------------------------------------------------------------
// act/ (kernel lead): the action path, the record, keyed repeats, policy calls.
export interface ResumeRequest {
  readonly actionID: ActionID;
  readonly answer: Answer;
  readonly answerer: Answerer;

  // The stored input, or the edited input once re-parsed.
  readonly input: unknown;

  // What the answer changed of the input, or none.
  readonly edits: readonly UserEdit[];
  readonly check: Extract<ActionCheck, { kind: 'answer' }>;

  // When a held answer was given, which an expiry since then doesn't undo; null for an answer now.
  readonly heldAtMs: number | null;
}

// A claim that lost to an earlier answer, an expiry or a withdrawal ends the resume as closed.
export type ResumeResult =
  | ActionResult
  | { readonly kind: 'closed'; readonly result: AnswerResult }
  | { readonly kind: 'held'; readonly by: readonly Hold[] }
  | { readonly kind: 'not-run'; readonly result: ActionResult };

type EditedCheck = Extract<
  ActionResult,
  { kind: 'invalid' } | { kind: 'refused' } | { kind: 'failed' }
>;

type ParsedInput =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly issues: readonly Issue[] };

export type StoredInput =
  | {
      readonly kind: 'present';
      readonly input: unknown;
      readonly parse: (value: unknown) => ParsedInput;
    }
  | { readonly kind: 'erased' }

  // Held, but its operation has gone, so nothing of it can run; only the words it kept show.
  | { readonly kind: 'gone'; readonly detail: string }

  // Held but unable to run, such as a damaged input.
  | { readonly kind: 'unreadable'; readonly detail: string };

export interface PolicyCheckRequest {
  readonly actionID: ActionID;
  readonly check: ActionCheck;
  readonly marks: WaitMarks;

  // Judged in place of the places the operation's impact names.
  readonly found?: FoundPlace;

  // A probe's look, which only its deny is worth keeping of.
  readonly isLook?: true;
}

// A ruling with the places it covers, or why the policy can't be asked, which no wait can mend: the
// action's input is gone or no longer parses, or it names a place that no request can go to.
export type PolicyCheck =
  | {
      readonly kind: 'ruled';
      readonly ruling: Ruling;
      readonly destinations: readonly Destination[];
      readonly contacts: JudgedImpact['contacts'];
    }
  | { readonly kind: 'unusable-input'; readonly reason: string }
  | { readonly kind: 'bad-place'; readonly reason: string };

// An action's card, drawn from the store as it stands now.
export interface DrawnCard {
  readonly description: Question['description'];

  // The places the card covers, or null when nothing works them out.
  readonly contacts: JudgedImpact['contacts'] | null;

  // Each subject the card drew on, so whatever copies it can link to them.
  readonly reads: readonly SubjectRef[];
}

interface RejectedAsk {
  readonly row: QuestionRow;
  readonly answerer: Answerer;

  // When a held answer was given; null for an answer given now.
  readonly heldAtMs: number | null;
}

export interface TouchedSubjects {
  readonly reads: SubjectRef[];
  readonly writes: SubjectRef[];
}

export interface Actions {
  readonly resume: (request: ResumeRequest) => Promise<ResumeResult>;

  readonly redraw: (ktx: KernelReadTx, actionID: ActionID, input: unknown) => Promise<DrawnCard>;

  // The description a question was raised with, for one that nothing redraws, or null once it is
  // erased or unreadable.
  readonly readRaised: (ktx: KernelReadTx, eventID: string) => Promise<Description | null>;
  readonly readInput: (ktx: KernelReadTx, actionID: ActionID) => Promise<StoredInput>;

  // Runs the operation's check on an input the user edited; null when the call can go on.
  readonly checkEdited: (
    ktx: KernelReadTx,
    actionID: ActionID,
    input: unknown,
  ) => Promise<EditedCheck | null>;
  readonly readResult: (
    ktx: KernelReadTx | KernelWriteTx,
    actionID: ActionID,
  ) => Promise<ActionResult>;
  readonly checkPolicy: (ktx: KernelWriteTx, request: PolicyCheckRequest) => Promise<PolicyCheck>;

  readonly readAction: (
    ktx: KernelReadTx | KernelWriteTx,
    actionID: ActionID,
  ) => Promise<ActionView | null>;

  // Opens no event, so it answers for an action whose record is damaged, where readAction throws.
  readonly readActionFacts: typeof readActionFacts;
  readonly readIsInputErased: (
    ktx: KernelReadTx | KernelWriteTx,
    actionID: ActionID,
  ) => Promise<boolean>;

  // Tells the distribution's hook of a rejection, with what the rules would judge of the action now.
  readonly tellRejected: (
    ktx: KernelWriteTx,
    marks: WaitMarks,
    rejected: RejectedAsk,
  ) => Promise<void>;

  // Adds each subject the work reads or writes to touched, when given.
  readonly featureWriteTx: (
    ktx: KernelWriteTx,
    feature: string,
    touched?: TouchedSubjects,
  ) => WriteTx<AnyScope>;
  readonly featureReadTx: (ktx: KernelReadTx, feature: string) => ReadTx<AnyScope>;
  readonly settle: (
    ktx: KernelWriteTx,
    actionID: ActionID,
    result: ActionResult,
    reads?: readonly SubjectRef[],
  ) => Promise<void>;
  readonly forget: (ktx: KernelWriteTx, request: ForgetRequest) => Promise<ForgetResult>;
}

// ---------------------------------------------------------------------------------------------
// questions/ (questions builder).
export interface Answerer {
  readonly actor: Actor;
  readonly presence: Presence | null;

  // The cause of the work that answers.
  readonly cause: readonly SubjectRef[];
}

export interface Questions {
  readonly raise: (
    ktx: KernelWriteTx,
    draft: QuestionDraft,
  ) => Promise<{ readonly questionID: QuestionID; readonly shortID: string }>;
  readonly claim: (ktx: KernelWriteTx, request: ClaimRequest) => Promise<Claim>;
  readonly answer: (
    answerer: Answerer,
    answer: Answer,
    checkAgain: CheckAgain,
  ) => Promise<AnswerResult>;
  readonly withdraw: (
    ktx: KernelWriteTx,
    by: WithdrawnBy,
    erasedEventIDs: readonly string[],
  ) => Promise<number>;

  // Withdraws each open question whose action uses the subject, or only the asker's when it names
  // one.
  readonly withdrawUsing: (
    ktx: KernelWriteTx,
    subject: SubjectRef,
    asker: Asker | null,
  ) => Promise<number>;

  // Withdraws the question with the short ID for whoever asked it.
  readonly withdrawAsked: (
    ktx: KernelWriteTx,
    shortID: string,
    asker: Pick<ActionView, 'actor' | 'cause'>,
  ) => Promise<WithdrawnAsked>;

  // Records the first time a client showed the question's card. A later time changes nothing.
  readonly markSeen: (ktx: KernelWriteTx, questionID: QuestionID) => Promise<void>;

  // When and why the user put the action's open question off, or null.
  readonly readLater: (ktx: KernelReadTx, actionID: ActionID) => Promise<PutOff | null>;

  // The action's question that closed last, with when the user approved the action, or null.
  readonly readClosed: (ktx: KernelReadTx, actionID: ActionID) => Promise<ClosedQuestion | null>;
  readonly read: (
    ktx: KernelReadTx,
    filter: QuestionsFilter & { readonly uses?: SubjectRef },
  ) => Promise<readonly Question[]>;

  // The action's open card as it would be drawn now, private lines and all, or null when none waits
  // or it can't be drawn. Only the user, who asked to see the words, may read it.
  readonly readPrivateCard: (ktx: KernelReadTx, actionID: ActionID) => Promise<Description | null>;

  // Whether an edit names a private line of the question's card, or none that it can find there.
  readonly readHasPrivateEdit: (
    ktx: KernelReadTx,
    questionID: QuestionID,
    edits: readonly Edit[],
  ) => Promise<boolean>;
  readonly readOpen: (ktx: KernelReadTx, about: QuestionsAbout) => Promise<OpenQuestions>;

  // Gives each approval held while its work was held again, once nothing holds it. It gives no other
  // once closing aborts, and the rest stay held for the next start.
  readonly runHeld: (write: KernelContext['write'], closing: AbortSignal) => Promise<void>;

  // Writes each expiry through write, so the worker owns those commits, and none once closing aborts.
  readonly expireDue: (write: KernelContext['write'], closing: AbortSignal) => Promise<void>;

  // The earliest expiry of an open question, or null when none expires.
  readonly readNextExpiryAtMs: (ktx: KernelReadTx) => Promise<number | null>;
}

// notices/ (questions builder): the durable outbox.
export interface Notices {
  // afterMs holds the first try back, so a caller that still waits can take the notice itself.
  readonly notifyLate: (ktx: KernelWriteTx, actionID: ActionID, afterMs?: number) => Promise<void>;

  // Ends the action's pending notice, because its caller has the result.
  readonly take: (ktx: KernelWriteTx, actionID: ActionID) => Promise<void>;
  readonly deliverDue: (ktx: KernelWriteTx, atMs: number) => Promise<number>;

  // The earliest next try of a pending notice, or null when none is pending.
  readonly readNextAttemptAtMs: (ktx: KernelReadTx) => Promise<number | null>;
}
