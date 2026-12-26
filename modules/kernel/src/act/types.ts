import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { ReadTransaction, SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import type { StoreHold } from '../holds/types.ts';
import type { HoldChange } from '../holds/write-hold.ts';
import type { FeatureTxScope, KernelContext, KernelParts } from '../kernel-parts.ts';
import type { OpenQuestions, QuestionsAbout } from '../questions/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import type { SendState } from '../sends/types.ts';
import type { WiredRegistry } from '../transactions/create-wired-registry.ts';
import type {
  ActionID,
  ActionResult,
  Actor,
  CauseStopped,
  DescriptionField,
  ForgetResult,
  Issue,
  JudgedImpact,
  Presence,
  Ruling,
} from '../types.ts';

// What a card says of where an action's requests go. A change in the contacts makes an open card
// stale, even one between two sites that the card names anyway.
export interface CardContacts {
  readonly fields: readonly DescriptionField[];
  readonly contacts: JudgedImpact['contacts'];

  // The subjects the contacts were read from, so a forget of one erases what copied them.
  readonly reads: readonly SubjectRef[];
}

// What the rules said of an action before its prepare, which goes into the log with its start or with
// the claim of its approval.
export interface FirstRuling {
  readonly ruling: Ruling;
  readonly cardContacts: CardContacts;
}

// The newest actions of one of a feature's own operations first, at most limit of them, each with
// what its record holds.
export type ReadOwnActions = (
  operation: string,
  options: OwnActionsOptions,
) => Promise<readonly OwnAction[]>;

interface OwnActionsOptions {
  readonly limit: number;
}

// One action as its record holds it. The input is the one it ran with, as the log keeps it: each
// secret field is a mark, and a forgotten input reads as erased.
export interface OwnAction {
  readonly id: ActionID;
  readonly shortID: string;

  // the short ID of the latest question the action raised, which its caller was given; null when
  // it raised none
  readonly questionShortID: string | null;

  // the end that the operation gave its latest question as it asked, or null for none
  readonly deadlineMs: number | null;
  readonly actorID: string;
  readonly askedAtMs: number;
  readonly state: ActionState;
  readonly input: ActionInput;
}

export type ActionState =
  | 'asked'
  | 'preparing'
  | Exclude<ActionResult['kind'], 'asked' | 'invalid' | 'unreachable' | 'stopped' | 'diverged'>;

export interface EndedAction {
  readonly id: ActionID;
  readonly operation: string;
  readonly state: ActionState;

  // How its send ended, or null for an action that sent nothing. An action of the state sent may have
  // failed to go out.
  readonly sendState: SendState | null;
}

export type ActionInput =
  | { readonly kind: 'present'; readonly value: unknown }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export interface ActionsRequest {
  readonly operation: string;
  readonly limit: number;
}

export interface ReadActions {
  readonly actions: readonly OwnAction[];

  // the subjects that the actions with an input drew on
  readonly drawnOn: readonly SubjectRef[];
}

// Who asked for an action, and what that work may do and use.
export interface ActionAsker {
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly onlyUses: readonly UseLimit[];

  // The operations the work may ask for, as its capability names them. An entry may stand for what a
  // feature brings.
  readonly reach: readonly string[];
}

export interface ActRequest extends ActionAsker {
  // The stretch of work that asks, one subject of the cause, or null for work with no end.
  readonly run: SubjectRef | null;
  readonly operation: string;
  readonly input: unknown;
  readonly inspection: boolean;
  readonly presence: Presence | null;
  readonly once: string | null;
  readonly waitForOutcomeMs: number | null;
  readonly signal: AbortSignal | null;

  // Hears the action's ID in the write that starts it, before any of its work runs. A write that is
  // tried again tells of another ID, and the last one counts.
  readonly onStarted: ((actionID: ActionID) => void) | null;
}

export interface ForgetRequest {
  readonly subject: SubjectRef;
  readonly actorID: string;
  readonly atMs: number;

  // The action whose apply forgets, which the forget leaves to finish; null outside an action.
  readonly actionID: ActionID | null;
}

export interface ActionsEnv {
  readonly owners: ReadonlyMap<string, FeatureTxScope['owner']>;
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
  readonly wired: WiredRegistry;
  readonly fingerprint: (purpose: string, bytes: Uint8Array) => Uint8Array;
  readonly forget: (tx: WriteTransaction, request: ForgetRequest) => Promise<ForgetResult>;
  readonly dropWords: (
    tx: WriteTransaction,
    request: Omit<ForgetRequest, 'actionID'>,
  ) => Promise<number>;
  readonly readOpenQuestions: (
    tx: ReadTransaction,
    about: QuestionsAbout,
  ) => Promise<OpenQuestions>;
  readonly readActions: (tx: ReadTransaction, request: ActionsRequest) => Promise<ReadActions>;
  readonly rejectHeldApprovals: (tx: WriteTransaction, request: RejectionRequest) => Promise<void>;
  readonly stopCause: (tx: WriteTransaction, request: StopRequest) => Promise<CauseStopped>;
  readonly withdrawQuestions: (tx: WriteTransaction, request: ChangeRequest) => Promise<number>;
  readonly writeHold: (tx: WriteTransaction, request: HoldRequest) => Promise<void>;
  readonly readHolds: (tx: ReadTransaction) => Promise<readonly StoreHold[]>;
}

interface HoldRequest {
  readonly change: HoldChange;
  readonly actorID: string;
  readonly atMs: number;
}

interface ChangeRequest {
  readonly subject: SubjectRef;
  readonly actorID: string;
  readonly atMs: number;
}

export interface RejectionRequest extends StopRequest {
  readonly note: string;
  readonly actionID: ActionID | null;
}

interface StopRequest {
  readonly cause: SubjectRef;
  readonly actorID: string;
  readonly atMs: number;
}

// A step of a commit that runs code outside the kernel. A write that waited outside the database
// runs again, skipping each step that waited.
export type WaitStage = 'impact' | 'policy' | 'apply' | 'answered';

export interface WaitMarks {
  // The step running now. It stops changing once the transaction is abandoned.
  current: WaitStage | null;
  readonly waited: ReadonlySet<WaitStage>;
  readonly signal: AbortSignal;
}

// The policy broke, so nobody ruled. It refuses a new action and an answer as a deny does, and makes
// a send wait.
export interface PolicyFault {
  readonly kind: 'fault';
  readonly reason: string;
}

export interface ActDeps {
  readonly context: KernelContext;
  readonly parts: KernelParts;
  readonly env: ActionsEnv;
}

// What the action's row holds, for work that a damaged record must not stop.
export interface ActionFacts {
  readonly operation: string;
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
  readonly once: string | null;
}

export interface ActionView {
  readonly id: ActionID;
  readonly shortID: string;
  readonly operation: string;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];

  // The key the caller acted under, or null when it gave none.
  readonly once: string | null;

  // What the work that asked may use, so an approval is judged under the same limits.
  readonly onlyUses: readonly UseLimit[];

  // What the work that asked may ask for, kept while a card or a send leaves the action unfinished.
  // Empty for one that kept none.
  readonly reach: readonly string[];
  readonly askedAtMs: number;
  readonly startedSeq: number;
  readonly input: ActionInput;
  readonly state: KernelTables['kernel_actions']['state'];
  readonly value: unknown;
}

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

export type EditedCheck = Extract<
  ActionResult,
  { kind: 'invalid' } | { kind: 'refused' } | { kind: 'failed' }
>;

export interface TouchedSubjects {
  readonly reads: SubjectRef[];
  readonly writes: SubjectRef[];
}
