import type {
  ActionOrigin,
  ActionResult,
  AnyScope,
  Scope,
  SubjectRef,
  UntypedCapability,
  UseLimit,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { z } from 'zod';
import type { typeKey } from './messages/type-key.ts';

// ---------------------------------------------------------------------------------------------
// Messages.

// How a model reads a message of one type. A runner with no model never asks.
export interface MessageWords<V = unknown> {
  // The sentence, from the value as a model reads it: short IDs, readable times and outside words
  // fenced. Left out, the model reads the value itself.
  readonly formatWords?: (shown: Shown<V>) => string;

  // The kind of element that holds it, such as reminder, or owner for words that stand for the
  // user's, such as a task's brief. Left out, it is message.
  readonly pickShownAs?: (value: V) => string;

  // Only the user's own view shows it, such as a file the assistant sent them. No step reads it.
  readonly isForUser?: true;
}

// A value as a model reads it: an ID and a time are text by then.
export type Shown<V> = V extends number
  ? number | string
  : V extends readonly (infer Entry)[]
    ? readonly Shown<Entry>[]
    : V extends object
      ? { readonly [Key in keyof V]: Shown<V[Key]> }
      : V;

// What a kind of message says, as a value with a schema, like an operation's output.
export interface MessageType<V = unknown> extends Omit<MessageWords<V>, 'pickShownAs'> {
  readonly value: z.ZodType<V>;
  readonly pickShownAs: (value: V) => string;

  // Whether a message is of this type, which also types its value.
  readonly is: (message: Message) => message is Message<V>;
}

// oxlint-disable-next-line typescript/no-explicit-any -- each type has a value of its own
export type AnyMessageType = MessageType<any>;

// A message as whoever runs the thread reads it.
export interface Message<V = unknown> {
  readonly id: string;

  // <feature>.<name>, as stored.
  readonly type: string;

  // null once something it copies was forgotten.
  readonly value: V | null;
  readonly atMs: number;
  readonly from: Sender;
  readonly answers: string | null;

  // The type that declared it, or null when its feature is no longer installed.
  readonly [typeKey]: AnyMessageType | null;
}

// user is only ever the actor the distribution names as the user. A screen or any other actor has a
// kind of its own, so its words never pass for the user's. actionID is the action that sent the
// message, whose cause names the session it came from.
export type Sender =
  | { readonly kind: 'user'; readonly actorID: string; readonly actionID: string }
  | { readonly kind: 'actor'; readonly actorID: string; readonly actionID: string }
  | { readonly kind: 'thread'; readonly threadID: string }
  | { readonly kind: 'feature'; readonly name: string };

export interface SendingAction extends ActionOrigin {
  readonly id: string;
}

export interface Delivery<V> {
  // The sender's own key: the same key again delivers nothing new.
  readonly key: string;
  readonly value: V;

  // Forgetting any of them erases what the message says.
  readonly copies: readonly SubjectRef[];

  // false: the thread reads it on its next turn, and no turn starts for it. A time starts one then,
  // unless the thread read the message sooner.
  readonly wake: boolean | { readonly atMs: number };

  // Who it is from, when it isn't the feature itself: the action that sends it, as tx.action, or
  // another thread.
  readonly from?: { readonly action: SendingAction } | { readonly thread: string };

  // It expects an answer. The asking thread hears if the other one ends without giving it.
  readonly asks?: true;

  // The message it answers.
  readonly answers?: string;
}

export type Delivered =
  | {
      readonly kind: 'accepted';
      readonly messageID: string;
      readonly wakes: boolean;

      // Set when the key was used before, so this is the first message and nothing new came.
      readonly isRepeat?: true;
    }
  | { readonly kind: 'ended' }
  | { readonly kind: 'unknown' };

export type ThreadState = 'open' | 'resting' | 'ended';

export interface ThreadView {
  readonly kind: string;
  readonly state: ThreadState;
}

// A part of the user's text that they pasted or dropped in, and so aren't their own words. Offsets
// count UTF-16 code units, as a JavaScript string's length does.
export interface PastedSpan {
  readonly start: number;
  readonly end: number;
  readonly source: 'pasted' | 'dropped';
}

export interface Text {
  readonly text: string;
  readonly pasted?: readonly PastedSpan[];

  // The name of the device the user wrote from, as it was then.
  readonly session?: string;

  // The zone their device was in, such as Asia/Tokyo, which the time they sent it shows in.
  readonly zone?: string;
}

// What a thread said, and the sender's own copies of it: forgetting one erases both.
export interface Said {
  readonly text: string;
  readonly copies?: readonly SubjectRef[];
}

export type MessageTypes = Readonly<Record<string, AnyMessageType>>;

export type ValueOf<T> = T extends MessageType<infer V> ? V : never;

export interface Threads<Types extends MessageTypes> {
  // text needs no declaration: every feature may deliver words.
  readonly deliver: <Name extends (keyof Types & string) | 'text'>(
    wired: WiredTx,
    threadID: string,
    type: Name,
    delivery: Delivery<Name extends keyof Types ? ValueOf<Types[Name]> : Text>,
  ) => Promise<Delivered>;
  readonly readThread: (wired: WiredRead, threadID: string) => Promise<ThreadView | null>;
}

// ---------------------------------------------------------------------------------------------
// Running a thread.

export interface Step<S extends Scope = AnyScope> {
  // run: the run the step works for, or null for a thread between runs or one that never has them.
  readonly thread: { readonly id: string; readonly run: SubjectRef | null };

  // What the thread may do, for a runner that offers it to a model. Act through act, below, so a
  // crash repeats nothing. It leaves out each operation whose result nixie keeps no copy of, since a
  // repeat could not give it back.
  readonly capability: Pick<UntypedCapability, 'actor' | 'list' | 'onlyUses' | 'cause'>;

  // The messages no step has taken yet, oldest first. Ask again during a long step.
  readonly unread: () => Promise<readonly Message[]>;

  // What the thread heard and said before, oldest first, from after a message. Its own words are
  // from the thread itself.
  readonly readPast: (afterMessageID: string | null, limit: number) => Promise<readonly Message[]>;

  // Acts as the thread. One key acts once with one operation, however often the step runs: after a
  // crash it returns what the first action became.
  readonly act: (key: string, operation: string, input: unknown) => Promise<ActionResult>;

  // What an earlier action under the key became, or null when none began. It never acts.
  readonly findAction: (key: string, operation: string) => Promise<ActionResult | null>;

  // One transaction, as the runner's feature. It throws StepOverError and writes nothing once the
  // step has returned, the thread has finished or a new run has begun since the step began, its
  // cause was stopped, or the host is stopping.
  readonly commit: <T>(work: (tx: StepTx<S>) => Promise<T>) => Promise<T>;

  // The commit's own transaction again, from inside a port that the commit's work called. A runner
  // that keeps records of its own, such as a model's transcript, comes back to the feature this way.
  readonly within: <T>(wired: WiredTx, work: (tx: StepTx<S>) => Promise<T>) => Promise<T>;

  // The step returned, the thread finished, or the host stopped, so nothing this step does will be
  // kept.
  readonly stopped: AbortSignal;

  // The user wants this turn over, and the run goes on: end the turn, and the thread waits for its
  // next message. It also aborts once the step returns, so a runner that kept the step hears it.
  readonly interrupted: AbortSignal;
}

export type StepTx<S extends Scope> = WriteTx<S> & {
  // Marks messages as read, with everything else this transaction keeps.
  readonly take: (messages: readonly Message[]) => Promise<void>;

  // Keeps what the thread says in its record, beside the messages it was sent, and returns the
  // message's ID. The record outlives whatever else the runner keeps of its work.
  readonly say: (said: Said) => Promise<string>;
};

export interface RunnerOptions<S extends Scope> {
  // How many of the feature's threads run at once.
  readonly slots: number;

  // Runs while the thread is open and a message wakes it, and again after a crash cut a step off.
  readonly runStep: (step: Step<S>) => Promise<{ readonly nextAtMs: number } | void>;

  // An open thread with no run is about to step, such as for a message that came after its last run
  // finished. A feature whose work is counted by run begins one here. The step that tidies up after
  // a stop runs without it, unless another message woke the thread too.
  readonly onWoken?: (tx: WriteTx<S>, threadID: string) => Promise<void>;

  // Steps the feature's threads through a pause of all of nixie, such as a conversation that the
  // user goes on talking to. A hold on any subject of a thread's cause still keeps it from its next
  // step, and the kernel still holds the sends and the approved actions of its steps.
  readonly runsWhileHeld?: true;
}

export interface NewThread {
  readonly id: string;
  readonly name: string;

  // What the thread is for, such as a task. It is in the cause of each action.
  readonly cause: readonly SubjectRef[];

  // The thread that started it, which hears the late answers once this one has ended. What the
  // starter may not do, this thread may not do either.
  readonly startedBy?: string;
}

export interface NewRun {
  // The runner feature's own subject, which is in the cause of each action while the run lasts.
  readonly run: SubjectRef;

  // Narrows the run inside its kind's column. Left out, the run may do all the thread may.
  readonly operations?: readonly string[];

  // The only things of a type that the run may use, such as two of the user's skills.
  readonly onlyUses?: readonly UseLimit[];
}

// What a thread may do now: its kind's column, less what its run or its starter was not given, and
// held to its run's and its starter's onlyUses.
export interface Allowed {
  readonly operations: readonly string[];
  readonly onlyUses: readonly UseLimit[];
}

export interface Leave {
  readonly leave: ThreadState;
}

// What the feature that runs threads does with its own.
export interface OwnThreads {
  readonly open: (wired: WiredTx, thread: NewThread) => Promise<void>;

  // Starts a stretch of work on an open or resting thread, which opens it. It never gives more than
  // the kind's column or the starter's, and a thread has one run at a time.
  readonly begin: (wired: WiredTx, threadID: string, run: NewRun) => Promise<void>;

  // The work is over, and the run ends. Its questions and requests stand, and their answers still
  // arrive.
  readonly finish: (wired: WiredTx, threadID: string, leave: Leave) => Promise<void>;

  // Calls the run off: its questions close and its unstarted sends drop. Only leave: 'open' gives
  // one more step, with runStopped. The feature that owns the runner chooses: one that starts outside
  // work stops with 'open', and finishes the thread once that step has tidied up.
  readonly stop: (wired: WiredTx, threadID: string, leave: Leave) => Promise<void>;

  // Ends the turn now running, and keeps the run. A thread that neither steps nor waits keeps
  // nothing of it.
  readonly interrupt: (wired: WiredTx, threadID: string) => Promise<void>;

  // How many messages that wake the thread no step has taken yet. Work that would end asks first.
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;

  // What any thread may do now, such as the one that asks to start another, or null for a thread
  // nixie doesn't know.
  readonly readAllowed: (wired: WiredRead, threadID: string) => Promise<Allowed | null>;
}

// ---------------------------------------------------------------------------------------------
// Tables.

export interface ThreadsTables {
  threads_threads: {
    thread_id: string;
    feature: string;
    kind: string;

    // JSON: the thread's own cause.
    cause: string;
    started_by: string | null;

    // JSON: the operations of the starter's column that the starter was not given, which this
    // thread never gets.
    withheld: string;

    // JSON: the starter's onlyUses, which hold this thread too.
    inherited_uses: string;
    state: ThreadState;

    // The run, while one lasts.
    run_type: string | null;
    run_id: string | null;

    // JSON: the operations the run was narrowed to, or null for the whole column.
    operations: string | null;

    // JSON: the run's own onlyUses.
    only_uses: string;

    // Changes whenever the thread finishes or a run begins, so a step can tell that its thread still
    // stands as it began.
    epoch: number;

    // 1 from the first message a step takes, or a late result a step holds, until the step ends,
    // so a crash in between runs it again.
    is_stepping: 0 | 1;

    // 1 from an interrupt until a step hears it, so a restart still ends the turn.
    is_interrupted: 0 | 1;
    next_at_ms: number | null;

    // How many wakes in a row between threads led to the thread's step now running, or else to its
    // last step. A step fixes it as it begins, and nothing it takes later changes it.
    wakes_in_row: number;

    // The message the count came from, kept after the step ends, so a stretch of wakes past the
    // limit is told of once. Null until a message wakes the thread.
    wakes_in_row_from: string | null;

    // The type of the message that woke the step now running, or null when nothing did.
    woken_by: string | null;
  };
  threads_messages: {
    message_id: string;
    event_id: string;
    seq: number;
    thread_id: string;
    type: string;
    sender: string;

    // A digest of the sender's key, which may hold words.
    sender_key: string;

    // self: what the thread itself said.
    from_kind: Sender['kind'] | 'self';
    from_id: string;

    // The action that sent it, for a message from an actor.
    from_action_id: string | null;
    wakes: 0 | 1;

    // The earliest time it may start a step; 0 for at once.
    wakes_at_ms: number;
    asks: 0 | 1;
    answers: string | null;

    // 1 once another thread answered it, or ended without answering.
    is_answered: 0 | 1;

    // How many wakes in a row between threads led to it: one more than its sending thread's, and 0
    // from anyone else.
    wakes_in_row: number;

    // held: a late result whose step never kept that it waits. The step runs again and learns the
    // result by repeating the call, so the thread isn't told a second time.
    // shown: only for the user's view, so no step reads it.
    state: 'held' | 'unread' | 'taken' | 'dropped' | 'shown';

    // The action a late result tells of, so a step that hears it another way drops the message.
    action_id: string | null;
    at_ms: number;

    // JSON: the subjects it copies.
    copies: string;
    is_forgotten: 0 | 1;
  };

  // The actions whose step kept that the answer is still to come.
  threads_awaited: { action_id: string };
}

export interface ThreadsScope {
  readonly name: 'threads';
  readonly tables: ThreadsTables;
  readonly subjects: 'threads.thread' | 'threads.message';
}
