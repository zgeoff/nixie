import type {
  ActionOrigin,
  Reach,
  ReadTx,
  Scope,
  SubjectRef,
  UseLimit,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { z } from 'zod';
import type { typeKey } from './messages/type-key.ts';
import type { FileRefusal, Text } from './messages/types.ts';
import type { ForgetMessage, ReadRecord } from './record/types.ts';
import type { InterruptOptions } from './runs/write-interrupted.ts';
import type { Step, StepEnd } from './steps/types.ts';

// ---------------------------------------------------------------------------------------------
// Messages.

// How a model reads a message of one type. A runner with no model never asks.
export interface MessageWords<V = unknown> {
  // The sentence, from the value as a model reads it: short IDs, readable times and outside words
  // fenced. Left out, the model reads the value itself.
  readonly formatWords?: (shown: Shown<V>) => string;

  // The sentence on the user's own page, which calls them you. Left out, the page shows what
  // formatWords gives.
  readonly formatUserWords?: (shown: Shown<V>) => string;

  // The kind of element that holds it, such as reminder, or owner for words that stand for the
  // user's, such as a task's brief. Left out, it is message.
  readonly pickShownAs?: (value: V) => string;

  // Only the user's own view shows it, such as a file the assistant sent them. No step reads it.
  readonly isForUser?: true;

  // Only the thread itself reads it, such as news of something it should know. The user's own view
  // leaves it out.
  readonly isForThread?: true;

  // Its value holds words as text's does, in text, with fileIDs and pasted beside them, so
  // threads.read shows it and a search finds it. Left out, the record takes it for facts.
  readonly hasWords?: true;

  // Nothing after it joins it in one request to a model, as nothing joins a task's brief. A runner that
  // reads messages in batches ends a batch here.
  readonly endsBatch?: true;
}

// A value as a model reads it: an ID and a time are text by then.
export type Shown<V> = V extends number
  ? number | string
  : V extends string & z.$brand
    ? string
    : V extends readonly (infer Entry)[]
      ? readonly Shown<Entry>[]
      : V extends object
        ? { readonly [Key in keyof V]: Shown<V[Key]> }
        : V;

// What a kind of message says, as a value with a schema, like an operation's output.
export interface MessageType<V = unknown> extends Omit<MessageWords<V>, 'pickShownAs'> {
  readonly value: z.ZodType<V>;

  // Opens a delivery's reference as the message value. Return null once the source is erased.
  readonly readValue?: (wired: WiredRead, query: ReferencedMessage) => Promise<V | null>;

  readonly pickShownAs: (value: V) => string;

  // Whether a message is of this type, which also types its value.
  readonly is: (message: Message) => message is Message<V>;
}

export interface ReferencedMessage {
  readonly reference: SubjectRef;
  readonly inboxID: string;
}

// oxlint-disable-next-line typescript/no-explicit-any -- each type has a value of its own
export type AnyMessageType = MessageType<any>;

// A message as whoever runs the thread reads it.
export interface Message<V = unknown> {
  readonly id: string;

  // Its place in the log.
  readonly seq: number;

  // <feature>.<name>, as stored.
  readonly type: string;

  // null when the message itself is erased or unreadable.
  readonly value: V | null;
  readonly atMs: number;

  // The earliest time it may start a step, or null when it starts none.
  readonly wakesAtMs: number | null;
  readonly wakeLimitReached?: true;

  // When what it tells of was due, where that is not when it came. A thread held since then counts
  // it as work that waited.
  readonly dueAtMs?: number;
  readonly from: Sender;

  // The ID of the thread it tells of, where its sender named one.
  readonly about?: string;

  // The thread said it, and whoever heard it may not have heard it all.
  readonly isCutShort?: true;

  // Set on the first message of each thread whose messages, of those a step reads together, came past
  // the wake limit and so woke nobody.
  readonly pastLimit?: PastLimit;

  // The type that declared it, or null when its feature is no longer installed.
  readonly [typeKey]: AnyMessageType | null;
}

export interface PastLimit {
  // How many of the thread's messages came past the limit, this one included.
  readonly count: number;

  // The message that woke the step, or null for a step that goes on with earlier work.
  readonly wokenBy: Message | null;

  // Whether a message from this step would wake the thread that sent them.
  readonly canReplyWake: boolean;
}

// user is only ever the actor the distribution names as the user, so no screen's words pass for theirs.
// actionID is the action that sent the message, whose cause names the session it came from. heard is what
// the feature's runner heard the user say, which no action proves.
export type Sender =
  | { readonly kind: 'user'; readonly actorID: string; readonly actionID: string }
  | { readonly kind: 'actor'; readonly actorID: string; readonly actionID: string }
  | { readonly kind: 'thread'; readonly threadID: string }
  | { readonly kind: 'feature'; readonly name: string }
  | { readonly kind: 'heard'; readonly feature: string };

export interface SendingAction extends Pick<ActionOrigin, 'actor' | 'cause'> {
  readonly id: string;
}

export interface Delivery<V> {
  // The sender's own key: the same key again delivers nothing new.
  readonly key: string;

  // The value checked at delivery, including its file access. With a reference, only the
  // reference is kept and the declaring feature supplies the value when a step reads it.
  readonly value: V;
  readonly reference?: SubjectRef;

  // A peer's post continues the count from its source, or begins at one without a source.
  // A reset starts a new count. Leave out the option for existing delivery behavior.
  readonly wakeChain?:
    | { readonly kind: 'peer'; readonly from?: string }
    | { readonly kind: 'reset' };

  // false: the thread reads it on its next turn, and no turn starts for it. A time starts one then,
  // unless the thread read the message sooner.
  readonly wake: boolean | { readonly atMs: number };

  // Who it is from, when it isn't the feature itself: the action that sends it, as tx.action, or
  // another thread.
  readonly from?: { readonly action: SendingAction } | { readonly thread: string };

  // The thread whose files the value names, for a feature that passes on what that thread may open.
  // Left out, whoever sends the message has to hold them.
  readonly givenBy?: string;

  // When what it tells of was due, such as a time that came while nixie was held.
  readonly dueAtMs?: number;

  // The ID of the thread it tells of, for the feature's own words about work on another thread. It
  // changes neither who the message is from nor what it wakes.
  readonly about?: string;
}

export type Delivered =
  | {
      readonly kind: 'accepted';
      readonly messageID: string;
      readonly wakes: boolean;
      readonly wakeLimitReached?: true;

      // Set when the key was used before, so this is the first message and nothing new came.
      readonly isRepeat?: true;
    }
  | { readonly kind: 'ended' }
  | { readonly kind: 'unknown' }
  | FileRefusal;

// Delivery status for the sender. A message the thread read stays present even if its words
// are erased later. A user-only message stays present until erased. Forgotten means the
// message was erased before a step read it. Unread means it still waits.
export type DeliveredState = 'unread' | 'present' | 'forgotten';

export type ThreadState = 'open' | 'ended';

export interface ThreadView {
  readonly kind: string;
  readonly state: ThreadState;

  // The thread that started it, or null. A message for one that has ended can go there.
  readonly startedBy: string | null;
}

export type {
  FileRefusal,
  GiveFiles,
  GivenFiles,
  Heard,
  PastedSpan,
  Said,
  Text,
} from './messages/types.ts';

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

  // What became of the feature's own messages on the thread, by the key each was delivered under. A
  // key never delivered has no entry.
  readonly readDelivered: (
    wired: WiredRead,
    threadID: string,
    keys: readonly string[],
  ) => Promise<ReadonlyMap<string, DeliveredState>>;

  // The open threads that may use at least one of the operations, by their column and their run. It
  // answers from the features as they stood before the commit it runs in, so a feature can tell each
  // thread that could use a tool in the commit that takes the tool away.
  readonly readThreadsThatMay: (
    wired: WiredRead,
    operations: readonly string[],
  ) => Promise<readonly string[]>;
}

// ---------------------------------------------------------------------------------------------
// Running a thread.

export type { ReservedReply } from './steps/reserve-reply.ts';
export type { OverLimit, Step, StepEnd, StepTx } from './steps/types.ts';

export interface RunnerOptions<S extends Scope> {
  // How many of the feature's threads run at once.
  readonly slots: number;

  // Slots beside slots, which step only a thread with a message of the user's: one that waits, or
  // one that the unfinished turn took. Other work never takes them. None when left out.
  readonly userSlots?: number;

  // Runs while the thread is open and a message wakes it, and again after a crash cut a step off.
  readonly runStep: (step: Step<S>) => Promise<StepEnd | void>;

  // An open thread with no run is about to step, such as for a message that came after its last run
  // finished. A feature whose work is counted by run begins one here. The step that tidies up after
  // a stop runs without it, unless another message woke the thread too.
  readonly onWoken?: (tx: WriteTx<S>, threadID: string) => Promise<void>;

  // The places a step's network goes to, read before each step. The rules judge each alone, by the
  // name <feature>.step, and one they ask about is refused unless its coveredBy stands in for the
  // user. Left out, the network reaches nothing.
  readonly reaches?: (tx: ReadTx<S>) => Promise<readonly Reach[]> | readonly Reach[];

  // Every wake starts a step in a pause of all of nixie too, as a call needs. Left out, the threads
  // wait. A hold on a subject of a thread's cause always holds it, and the kernel still holds what its
  // steps send.
  readonly runsWhileHeld?: true;

  // The threads have no column of their own in the capabilities table. Each step reads the column of
  // the thread that started them, and their actions count toward the limits of its run.
  readonly followsStarter?: true;
}

export interface NewThread {
  readonly id: string;

  // What the thread is for, such as a task. It is in the cause of each action.
  readonly cause: readonly SubjectRef[];

  // The thread that started it, which hears the late answers once this one has ended. What the
  // starter may not do, this thread may not do either.
  readonly startedBy?: string;
}

export interface NewRun {
  // The runner feature's own subject, which is in the cause of each action while the run lasts.
  readonly run: SubjectRef;

  // Narrows the run inside its kind's column, its triggers too. Left out, the run may do all the
  // thread may.
  readonly operations?: readonly string[];

  // The only things of a type that the run may use, such as two of the user's skills.
  readonly onlyUses?: readonly UseLimit[];

  // How often the run may act, by operation. One left out has no limit.
  readonly maxActions?: Readonly<Record<string, number>>;
}

// What a thread may do now: its kind's column, less what its run or its starter was not given, and
// held to its run's and its starter's onlyUses.
export interface Allowed {
  readonly operations: readonly string[];

  // The triggers in the same column, which it may wait for.
  readonly triggers: readonly string[];
  readonly onlyUses: readonly UseLimit[];
}

export interface Leave {
  readonly leave: ThreadState;
}

// What the feature that runs threads does with its own.
export interface OwnThreads {
  readonly open: (wired: WiredTx, thread: NewThread) => Promise<void>;

  // Starts a stretch of work on an open thread. It never gives more than
  // the kind's column or the starter's, and a thread has one run at a time.
  readonly begin: (wired: WiredTx, threadID: string, run: NewRun) => Promise<void>;

  // The work is over, and its run ends, which it returns. Its questions and requests stand, and
  // their answers still arrive.
  readonly finish: (wired: WiredTx, threadID: string, leave: Leave) => Promise<SubjectRef | null>;

  // Calls the run off, and returns it: its questions close and its unstarted sends drop. Only leave:
  // 'open' gives one more step, with runStopped, so a feature that starts outside work can tidy up in
  // that step and finish the thread then.
  readonly stop: (wired: WiredTx, threadID: string, leave: Leave) => Promise<SubjectRef | null>;

  // Ends the turn and keeps the run. Returns false for another feature's thread.
  // Only an explicit stop asks to reject the thread's held approvals with a note.
  readonly interrupt: (
    wired: WiredTx,
    threadID: string,
    options?: InterruptOptions,
  ) => Promise<boolean>;

  // Steps the thread at once when it only waits for the time that its last step named, such as one
  // whose model came back. Returns false while a step of it runs, which may have looked too early, so
  // ask again.
  readonly lookAgain: (wired: WiredTx, threadID: string) => Promise<boolean>;

  // How many messages that wake the thread no step has taken yet. Work that would end asks first.
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;

  // How many waits one of the feature's threads still waits on. It counts those the thread set for
  // itself while they can fire, and those an operation set for it, such as for a reply, until they have
  // woken it once. It counts none that a feature set with waits of its own.
  readonly countWaits: (wired: WiredRead, threadID: string) => Promise<number>;

  // Stops the waits of one of the feature's threads that never end by themselves, and returns how many.
  // One with an end stays, and so do one that comes once and one that an operation set for the thread.
  readonly stopEndlessWaits: (wired: WiredTx, threadID: string) => Promise<number>;

  // What any thread may do now, such as the one that asks to start another, or null for a thread
  // nixie doesn't know.
  readonly readAllowed: (wired: WiredRead, threadID: string) => Promise<Allowed | null>;

  // One page of what the user's own view shows of one of the feature's threads: what it heard, what
  // it said and what only the user sees, without what the service told the thread itself. A
  // forgotten message keeps its place, with no value.
  readonly readRecord: ReadRecord;

  // Erases what one message on one of the feature's threads says. The
  // message keeps its place, its sender and its time.
  readonly forgetMessage: ForgetMessage;
}

// ---------------------------------------------------------------------------------------------
// Triggers and waits.
export type {
  AnyTrigger,
  AskedRecent,
  AskedWait,
  AskerWait,
  BrokenWait,
  Fired,
  FireResult,
  Firing,
  NewWait,
  OfferedTriggers,
  OfferOptions,
  Recent,
  RecentOf,
  SetWaitForAsker,
  SetWait,
  NewlySetWait,
  StoppedWait,
  Trigger,
  TriggerListing,
  TriggerMap,
  TriggersOf,
  Wait,
  WaitBreak,
  Waits,
  WaitUseOptions,
  WaitView,
  When,
} from './triggers/types.ts';

export type { ThreadsScope, ThreadsTables } from './schema/types.ts';
