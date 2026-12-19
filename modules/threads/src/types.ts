import type {
  ActionOrigin,
  ActionResult,
  AnyScope,
  Scope,
  SubjectID,
  SubjectRef,
  UntypedCapability,
  UseLimit,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { z } from 'zod';
import type { typeKey } from './messages/message-type.ts';

// ---------------------------------------------------------------------------------------------
// Messages.

// How a model reads a message of one type. A runner with no model never asks.
export interface MessageWords<V = unknown> {
  // The sentence, from the value as a model reads it: short IDs, readable times and outside words
  // fenced. Left out, the model reads the value itself.
  readonly words?: (shown: Shown<V>) => string;

  // The kind of element that holds it, such as reminder, or owner for words that stand for the
  // user's, such as a task's brief. Left out, it is message.
  readonly shownAs?: (value: V) => string;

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
export interface MessageType<V = unknown> extends MessageWords<V> {
  readonly value: z.ZodType<V>;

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

// A message as the user's own view shows it, whether or not a step has read it.
export interface RecordedMessage extends Message {
  // What the thread itself said is from this thread.
  readonly threadID: string;

  // The feature that delivered it, or that runs the thread.
  readonly sender: string;

  // damaged: it won't open, and nothing the user did made it so.
  readonly state: 'present' | 'forgotten' | 'damaged';
}

// One page of a thread's record, oldest first. At most one of after, before, isNewest and messageID.
export interface RecordQuery {
  readonly after?: string | undefined;
  readonly before?: string | undefined;
  readonly isNewest?: true | undefined;
  readonly messageID?: string | undefined;

  // Only the forgotten ones.
  readonly isForgotten?: true | undefined;

  // Only what the user wrote.
  readonly isFromUser?: true | undefined;
  readonly limit: number;
}

export type ForgottenMessage =
  | {
      readonly kind: 'forgotten';
      readonly sender: string;

      // What the message copied, which a forget of it leaves in place.
      readonly copies: readonly SubjectRef[];
    }
  | { readonly kind: 'already-forgotten' }
  | { readonly kind: 'not-found' };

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
  | { readonly kind: 'unknown' }

  // The sender may not open this file, or it is one more than a message takes. Nothing was delivered.
  | { readonly kind: 'no-file' | 'too-many-files'; readonly fileID: string };

export type ThreadState = 'open' | 'resting' | 'ended';

export interface ThreadView {
  readonly kind: string;
  readonly state: ThreadState;
}

export interface Text {
  readonly text: string;
  readonly files: readonly string[];
}

// What a thread said, and the sender's own copies of it: forgetting one erases both.
export interface Said extends Text {
  readonly copies?: readonly SubjectRef[];
}

export type MessageTypes = Readonly<Record<string, AnyMessageType>>;

export type ValueOf<T> = T extends MessageType<infer V> ? V : never;

export interface Threads<Types extends MessageTypes> {
  // text needs no declaration: every feature may deliver words and files.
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

// Opens files to the thread that gets a message, or returns why it opened none. The files service's
// give fits it.
export type GiveFiles = (wired: WiredTx, request: GivenFiles) => Promise<FilesRefused | null>;

export type FilesRefused = Extract<Delivered, { readonly fileID: string }>;

export interface GivenFiles {
  readonly fileIDs: readonly string[];
  readonly threadID: string;
  readonly message: SubjectRef;
  readonly from:
    | { readonly kind: 'action'; readonly action: ActionOrigin }
    | { readonly kind: 'thread'; readonly threadID: string }
    | { readonly kind: 'feature'; readonly name: string };
}

// The files a message of one type names.
export type CollectFileIDs = (type: string, value: unknown) => readonly string[];

export interface Step<S extends Scope = AnyScope> {
  readonly thread: {
    readonly id: string;
    readonly run: SubjectRef | null;
  };

  // What the thread may do, for a runner that offers it to a model. Act through act, below, so a
  // crash repeats nothing.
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
  // thread's run has ended or changed.
  readonly commit: <T>(work: (tx: StepTx<S>) => Promise<T>) => Promise<T>;

  // The commit's own transaction again, from inside a port that the commit's work called. A runner
  // that keeps records of its own, such as a model's transcript, comes back to the feature this way.
  readonly within: <T>(wired: WiredTx, work: (tx: StepTx<S>) => Promise<T>) => Promise<T>;

  // stopped: the run or the host stopped, so nothing this step does will be kept.
  // interrupted: the user wants this turn over, and the run goes on.
  readonly stopped: AbortSignal;
  readonly interrupted: AbortSignal;
}

export type StepTx<S extends Scope> = WriteTx<S> & {
  // Marks messages as read, with everything else this transaction keeps.
  readonly take: (messages: readonly Message[]) => Promise<void>;

  // Keeps what the thread says in its record, beside the messages it was sent. The record outlives
  // whatever else the runner keeps of its work.
  // Returns the message's ID.
  readonly say: (said: Said) => Promise<string>;
};

export interface RunnerOptions<S extends Scope> {
  // How many of the feature's threads run at once.
  readonly slots: number;

  // Runs while the thread is open and a message wakes it, and again after a crash cut a step off.
  readonly step: (step: Step<S>) => Promise<{ readonly nextAtMs: number } | void>;

  // An open thread with no run is about to step. Work that is counted by run begins one here.
  readonly woken?: (tx: WriteTx<S>, threadID: string) => Promise<void>;
}

export interface NewThread {
  readonly id: string;
  readonly name: string;

  // What the thread is for, such as a task. It is in the cause of each action, after a stop too.
  readonly cause: readonly SubjectRef[];

  // The thread that started it, which hears the late answers once this one has ended. What the
  // starter was not given, this thread can't have either.
  readonly startedBy?: string;
}

export interface NewRun {
  readonly run: SubjectRef;

  // Narrows the run inside its kind's operations.
  readonly operations?: readonly string[];

  // The only things of a type that the run may use, such as two of the user's skills. The feature
  // that owns the things gives the limit, so this one needn't know what it names.
  readonly onlyUses?: readonly UseLimit[];
}

// What a thread may do now: its kind's operations, less what its run or its starter was not given.
export interface ThreadReach {
  readonly operations: readonly string[];
  readonly onlyUses: readonly UseLimit[];
}

export interface Leave {
  readonly leave: ThreadState;
}

// What the feature that runs threads does with its own.
export interface OwnThreads {
  readonly open: (wired: WiredTx, thread: NewThread) => Promise<void>;
  readonly begin: (wired: WiredTx, threadID: string, run: NewRun) => Promise<void>;

  // The work is over. Its questions and requests stand, and their answers still arrive.
  readonly finish: (wired: WiredTx, threadID: string, leave: Leave) => Promise<void>;

  // The work is called off: its questions close, its waiting requests are dropped, and what runs for
  // it is told to end. A thread left open gets one more step, with runStopped.
  readonly stop: (wired: WiredTx, threadID: string, leave: Leave) => Promise<void>;

  // Ends the turn now running, and keeps the run.
  readonly interrupt: (wired: WiredTx, threadID: string) => Promise<void>;

  // How many messages that wake the thread no step has taken yet. Work that would end asks first.
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;

  // The thread's questions to other threads that nobody has answered.
  readonly readAsking: (wired: WiredRead, threadID: string) => Promise<readonly string[]>;

  // What any thread may do now, such as the one that asks to start another. null when it is unknown.
  readonly readReach: (wired: WiredRead, threadID: string) => Promise<ThreadReach | null>;

  // The words and the features' messages of one thread, as the user's own view shows them. What the
  // service itself tells a thread, such as a late result, is left out.
  readonly readRecord: (
    wired: WiredRead,
    threadID: string,
    query: RecordQuery,
  ) => Promise<readonly RecordedMessage[]>;

  // Erases what one message says, with every copy of it. It keeps its place, its sender and its time.
  readonly forgetMessage: (
    wired: WiredTx,
    threadID: string,
    messageID: string,
  ) => Promise<ForgottenMessage>;
}

export type MakeCapability = (
  reach: readonly string[],
  cause: readonly SubjectRef[],
  onlyUses: readonly UseLimit[],
) => UntypedCapability;

// ---------------------------------------------------------------------------------------------
// Wake rules: whether news from outside wakes a thread, and when.

// Match is what a rule of one source can ask for, such as a sender. The source declares it.
export interface NewWakeRule<Match> {
  readonly match: Match;

  // The thread to wake, as the action's cause names it, or another the user named.
  readonly threadID: string;

  // Counts the news from this time, such as when a mail was sent whose answer the rule waits for.
  readonly sinceMs: number;

  // null: until it is cancelled or its thread ends.
  readonly untilMs: number | null;

  // At most one wake in this time. News that comes sooner waits for it, together.
  readonly windowMs: number;
}

// replaced: a live rule of the source with the same match and thread took the new times, and keeps
// its ID.
export type SetWakeRule =
  | { readonly kind: 'set' | 'replaced'; readonly ruleID: string }
  | { readonly kind: 'no-thread' };

export interface WakeRule<Match> extends NewWakeRule<Match> {
  readonly ruleID: string;
}

export interface News<Match> {
  readonly atMs: number;

  // Whether a rule's match fits. Only the source knows what its news says.
  readonly fits: (match: Match) => boolean;
}

// One thread that the news is for: give wake to deliver, with the rules to name in the message.
export interface Wake {
  readonly threadID: string;
  readonly ruleIDs: readonly SubjectID<'threads.rule'>[];
  readonly wake: { readonly atMs: number };
}

export interface WakeRules<Match> {
  readonly set: (wired: WiredTx, rule: NewWakeRule<Match>) => Promise<SetWakeRule>;

  // false when the source has no such live rule.
  readonly cancel: (wired: WiredTx, ruleID: string) => Promise<boolean>;
  readonly readRules: (wired: WiredRead) => Promise<readonly WakeRule<Match>[]>;

  // The threads this news is for, in the transaction that keeps the news and delivers it.
  readonly resolveWakes: (wired: WiredTx, news: News<Match>) => Promise<readonly Wake[]>;
}

// ---------------------------------------------------------------------------------------------
// Tables.

export interface ThreadsTables {
  threads_rules: {
    rule_id: string;

    // The event that holds what the rule matches.
    event_id: string;
    source: string;
    thread_id: string;
    since_ms: number;
    until_ms: number | null;
    window_ms: number;

    // The rule's last wake, which may still be to come.
    last_wake_at_ms: number | null;
  };

  threads_threads: {
    thread_id: string;
    feature: string;
    kind: string;

    // JSON: the thread's own cause, without its run.
    cause: string;
    started_by: string | null;

    // JSON: the operations its starter was not given, and the limits its starter was under.
    withheld: string;
    inherited_uses: string;
    state: ThreadState;
    run_type: string | null;
    run_id: string | null;

    // JSON: the operations the run is narrowed to, or null for all of the kind's.
    operations: string | null;

    // JSON: the run's own limits on what it uses.
    only_uses: string;

    // Changes whenever a run begins or ends, so a step can tell that its run is still the one.
    epoch: number;

    // 1 from the first message a step takes until the step ends, so a crash in between runs it again.
    is_stepping: 0 | 1;

    // 1 from an interrupt until a step that heard it ends, so a crash in between loses none.
    is_interrupted: 0 | 1;
    next_at_ms: number | null;

    // How many times in a row threads have woken each other, up to what the last step acted on.
    exchange: number;
  };
  threads_messages: {
    message_id: string;
    event_id: string;
    seq: number;
    thread_id: string;
    type: string;
    sender: string;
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
    exchange: number;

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

  // Who waits for which trigger.
  threads_waits: {
    wait_id: string;

    // The event that holds what the wait asks for.
    event_id: string;

    // The feature that waits, and its own key.
    feature: string;
    key: string;
    trigger_name: string;

    // The kind of thread that set it, or you, whose right to the trigger counts each time it fires.
    caller_kind: string;
    since_ms: number;
    until_ms: number | null;
    window_ms: number;
    last_wake_at_ms: number | null;
  };
}

export interface ThreadsScope {
  readonly name: 'threads';
  readonly tables: ThreadsTables;
  readonly subjects: 'threads.thread' | 'threads.message' | 'threads.rule' | 'threads.wait';
}
