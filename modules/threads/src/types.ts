import type {
  ActionOrigin,
  ActionResult,
  AnyScope,
  FeatureNetwork,
  JsonValue,
  Reach,
  ReadTx,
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
import type { FileRefusal, Said, Text } from './messages/types.ts';
import type { ForgetMessage, ReadRecord } from './record/types.ts';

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

  // Only the thread itself reads it, such as news of something it should know. The user's own view
  // leaves it out.
  readonly isForThread?: true;

  // Its value holds words as text's does, in text, with fileIDs and pasted beside them, so
  // threads.read shows it and a search finds it. Left out, the record takes it for facts.
  readonly hasWords?: true;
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

  // The earliest time it may start a step, or null when it starts none.
  readonly wakesAtMs: number | null;

  // When what it tells of was due, where that is not when it came. A thread held since then counts
  // it as work that waited.
  readonly dueAtMs?: number;
  readonly from: Sender;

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

// user is only ever the actor the distribution names as the user. A screen or any other actor has a
// kind of its own, so its words never pass for the user's. actionID is the action that sent the
// message, whose cause names the session it came from.
export type Sender =
  | { readonly kind: 'user'; readonly actorID: string; readonly actionID: string }
  | { readonly kind: 'actor'; readonly actorID: string; readonly actionID: string }
  | { readonly kind: 'thread'; readonly threadID: string }
  | { readonly kind: 'feature'; readonly name: string };

export interface SendingAction extends Pick<ActionOrigin, 'actor' | 'cause'> {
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

  // When what it tells of was due, such as a time that came while nixie was held.
  readonly dueAtMs?: number;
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
  | FileRefusal;

export type ThreadState = 'open' | 'ended';

export interface ThreadView {
  readonly kind: string;
  readonly state: ThreadState;
}

export type {
  FileRefusal,
  GiveFiles,
  GivenFiles,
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
}

// ---------------------------------------------------------------------------------------------
// Running a thread.

export interface Step<S extends Scope = AnyScope> {
  // run: the run the step works for, or null for a thread between runs or one that never has them.
  readonly thread: { readonly id: string; readonly run: SubjectRef | null };

  // What the thread may do, for a runner that offers it to a model. Act through act, below, so a
  // crash repeats nothing. It leaves out each operation whose result nixie keeps no copy of, since a
  // repeat could not give it back.
  readonly capability: Pick<
    UntypedCapability,
    'actor' | 'listOffered' | 'findListing' | 'onlyUses' | 'cause'
  >;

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

  // Reaches the places that the runner's reaches name and the rules allow, for work with no action,
  // such as a socket. It closes with the step. A change outside is an action.
  readonly network: FeatureNetwork;

  // The step returned, the thread finished, or the host stopped, so nothing this step does will be
  // kept.
  readonly stopped: AbortSignal;

  // The user wants this turn over, and the run goes on: end the turn and return. A step hears one
  // interrupt, so leave each message that came since for the next step, which hears its own. It also
  // aborts once the step returns, so a runner that kept the step hears it.
  readonly interrupted: AbortSignal;

  // Aborts at the first forget after this place in the log, at once when one has already come. It
  // tells that something went, not what. Take the place from readLastForgetSeq, in the read that
  // gave the words.
  readonly forgotten: (sinceSeq: number) => AbortSignal;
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

  // The places a step's network goes to, read before each step. The rules judge each alone, by the
  // name <feature>.step, and one they ask about is refused unless its coveredBy stands in for the
  // user. Left out, the network reaches nothing.
  readonly reaches?: (tx: ReadTx<S>) => Promise<readonly Reach[]> | readonly Reach[];

  // Steps the feature's threads through a pause of all of nixie, such as a conversation that the
  // user goes on talking to. A hold on any subject of a thread's cause still keeps it from its next
  // step, and the kernel still holds the sends and the approved actions of its steps.
  readonly runsWhileHeld?: true;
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

  // The work is over, and the run ends. Its questions and requests stand, and their answers still
  // arrive.
  readonly finish: (wired: WiredTx, threadID: string, leave: Leave) => Promise<void>;

  // Calls the run off: its questions close and its unstarted sends drop. Only leave: 'open' gives
  // one more step, with runStopped. The feature that owns the runner chooses: one that starts outside
  // work stops with 'open', and finishes the thread once that step has tidied up.
  readonly stop: (wired: WiredTx, threadID: string, leave: Leave) => Promise<void>;

  // Ends the turn now running, and keeps the run. A thread that neither steps nor waits keeps
  // nothing of it. Returns true when the feature opened the thread, even if nothing was kept, and
  // false for any other, so a service that only knows the thread can ask each feature in turn.
  readonly interrupt: (wired: WiredTx, threadID: string) => Promise<boolean>;

  // How many messages that wake the thread no step has taken yet. Work that would end asks first.
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;

  // What any thread may do now, such as the one that asks to start another, or null for a thread
  // nixie doesn't know.
  readonly readAllowed: (wired: WiredRead, threadID: string) => Promise<Allowed | null>;

  // One page of what the user's own view shows of one of the feature's threads: what it heard, what
  // it said and what only the user sees, without what the service told the thread itself. A
  // forgotten message keeps its place, with no value.
  readonly readRecord: ReadRecord;

  // Erases what one message on one of the feature's threads says, with every copy of it. The
  // message keeps its place, its sender and its time.
  readonly forgetMessage: ForgetMessage;
}

// ---------------------------------------------------------------------------------------------
// Triggers and waits.

// Something that can happen, as the feature that notices it offers it. Others know it as
// <feature>.<name>, and the capabilities table names it so in a kind's column.
export interface Trigger<Match = unknown, V = unknown> {
  // When it fires, for whoever chooses one.
  readonly description: string;

  // What a wait may ask for, such as a sender.
  readonly match: z.ZodType<Match>;

  // What a firing is worth while the waiter's last run still works: skip drops it, count delivers it.
  // The waiter hears it and decides.
  readonly whileRunning: 'skip' | 'count';

  // It comes once for each wait, such as one time. Left out, it may come again.
  readonly comesOnce?: true;

  // The type of the message a firing delivers, which a threads.messages.use() of the same feature
  // declares.
  readonly message: MessageType<V>;
}

// oxlint-disable-next-line typescript/no-explicit-any -- each trigger has a match and a message of its own
export type AnyTrigger = Trigger<any, any>;

export type TriggerMap = Readonly<Record<string, AnyTrigger>>;

// One feature's triggers by their full names, which a distribution adds to its operations to type a
// capabilities table that has a row for each.
export type TriggersOf<Feature extends string, Offers extends TriggerMap> = {
  readonly [Name in keyof Offers & string as `${Feature}.${Name}`]: Offers[Name];
};

// A trigger as a caller that may wait for it sees it: when it fires, and the JSON Schema of what a
// wait may ask of it. A match no JSON Schema can show takes any value here, and the wait still
// checks it.
export interface TriggerListing {
  readonly on: string;
  readonly description: string;
  readonly match: Readonly<Record<string, unknown>>;
}

// Which trigger a wait is for, by its full name, and what it asks for. The waiter reads neither.
export interface When {
  readonly on: string;
  readonly match: JsonValue;
}

// A wait as the feature that offers its trigger sees it.
export interface Wait {
  readonly waitID: string;
  readonly on: string;
  readonly match: JsonValue;
}

// A wait that ended, as the feature that offers its trigger sees it. match is undefined once what the
// wait asked for was forgotten.
export interface StoppedWait extends Omit<Wait, 'match'> {
  readonly match: JsonValue | undefined;
}

// What a new wait asks for, by the trigger's name without the feature's, as the offer's match reads
// it.
export type AskedWait<Offers extends TriggerMap> = {
  readonly [Name in keyof Offers & string]: {
    readonly name: Name;
    readonly match: MatchOf<Offers[Name]>;
  };
}[keyof Offers & string];

export interface OfferOptions<S extends Scope, Offers extends TriggerMap> {
  // By name, without the feature's.
  readonly offers: Offers;

  // Why nobody can wait for this now, in a sentence that says what to change, or null, such as for a
  // time that has passed. Asked for a match that fits the trigger's shape, before anything is kept.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every offer as one type and hands each only a match its own schema read
  checkWait?(tx: ReadTx<S>, asked: AskedWait<Offers>): Promise<string | null>;

  // Somebody waits from now on, or asks for something else under the same wait. Runs in the
  // setter's commit, as the feature, such as to set a timer for the wait.
  readonly onWaitSet?: (tx: WriteTx<S>, wait: Wait) => Promise<void>;

  // When a wait may next fire, where the feature knows that ahead, or null.
  readonly readNextAtMs?: (tx: ReadTx<S>, wait: Wait) => Promise<number | null>;

  // Nobody waits under the wait any more, or it heard its last firing. Runs in the stopper's commit,
  // as the feature.
  readonly onWaitStopped?: (tx: WriteTx<S>, wait: StoppedWait) => Promise<void>;
}

export interface Firing<Match = unknown, V = unknown> {
  // When it happened. A wait set later doesn't hear it, and one that ended by then doesn't either.
  readonly atMs: number;

  // Whether a wait asks for this, from what it asks, as the offer's match reads it.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every trigger's firing as one type and hands each only a match its own offer's schema read
  isMatch(match: Match, waitID: string): boolean;

  // Whether nothing more can come for the wait, such as when it asked for one time. The wait stops
  // in the same commit, unless its waiter set it again. One that couldn't hear this, or whose thread
  // refused it, stays and is marked broken. Left out, more may come.
  readonly isLast?: (waitID: string) => boolean;

  // What each thread that hears it is told. A wait hears one key once.
  readonly message: {
    readonly key: string;
    readonly value: V;

    // Forgetting any of them erases what the message says.
    readonly copies: readonly SubjectRef[];

    // When it was due, where that is not when it came.
    readonly dueAtMs?: number;
  };
}

type MatchOf<T> = T extends { readonly match: z.ZodType<infer Match> } ? Match : never;

type MessageOf<T> = T extends { readonly message: MessageType<infer V> } ? V : never;

export interface OfferedTriggers<Offers extends TriggerMap> {
  // Finds each wait that hears the firing, and delivers the message to the thread its waiter names,
  // in the caller's transaction. A thread that can't take it opens nothing, and the caller's work
  // goes on.
  readonly fire: <Name extends keyof Offers & string>(
    wired: WiredTx,
    name: Name,
    firing: Firing<MatchOf<Offers[Name]>, MessageOf<Offers[Name]>>,
  ) => Promise<void>;

  // Whether whoever acts may stop a wait for one of this feature's triggers, as its waiter says. An
  // operation that changes what a wait hears, such as one that skips a time, asks this first. false
  // for a wait that nixie doesn't know, or one for another feature's trigger.
  readonly mayStop: (
    wired: WiredRead,
    waitID: string,
    by: Pick<ActionOrigin, 'actor' | 'cause'>,
  ) => Promise<boolean>;
}

// The waiter's own key, as it set the wait, with what the trigger is worth while its run works.
export interface Fired {
  readonly key: string;
  readonly waitID: string;
  readonly whileRunning: Trigger['whileRunning'];

  // Nothing more can come for the wait, which stops once onFired returns, so the waiter may end what
  // it kept the wait for.
  readonly isLast: boolean;
}

// Why a wait can't fire: what it asks for no longer fits the trigger, the feature that offers it has
// gone for longer than sourceGoneMs, a thread refused what it fired, or its last firing came while
// the waiter might not hear the trigger.
export type WaitBreak = 'match' | 'source-gone' | 'refused' | 'missed';

export interface BrokenWait {
  readonly key: string;
  readonly waitID: string;
  readonly reason: WaitBreak;
}

export interface WaitUseOptions<S extends Scope> {
  // Picks the thread that hears a firing, which it may open here, or null for none. The delivery
  // goes in the same commit, and a thread that refuses it takes back what this wrote.
  readonly onFired: (tx: WriteTx<S>, fired: Fired) => Promise<string | null>;

  // A wait can no longer fire, told once for each time it breaks.
  readonly onWaitBroken?: (tx: WriteTx<S>, broken: BrokenWait) => Promise<void>;

  // Whether whoever acts may stop the wait, by the same rule as the waiter's own operation that
  // stops it. Left out, only the user may.
  readonly mayStop?: (
    tx: ReadTx<S>,
    wait: Pick<Fired, 'key' | 'waitID'>,
    by: Pick<ActionOrigin, 'actor' | 'cause'>,
  ) => Promise<boolean>;
}

export interface NewWait {
  // The waiter's own key. The same key again asks for something else, and keeps the wait when its
  // trigger is the same.
  readonly key: string;
  readonly when: When;

  // The action's cause. Its last thread is a ceiling on what the wait may hear, as a starter is.
  // A stop of any of it stops the wait from hearing.
  readonly cause: readonly SubjectRef[];

  // Narrows what the wait may hear, as a run's operations narrow a run.
  readonly operations?: readonly string[];

  // Forgetting any of them erases what the wait asks for, and the wait stops firing.
  readonly copies?: readonly SubjectRef[];

  // At most one wake in this time. A firing sooner is delivered at once, and wakes the thread once
  // the window passes.
  readonly windowMs?: number;

  // Nothing fires at or after it.
  readonly untilMs?: number;
}

export type SetWait =
  | { readonly kind: 'set'; readonly waitID: string }

  // reason names what may be waited for, the shape the match takes, or the window or end that would
  // do. path is the field of the wait, or of its when.
  | {
      readonly kind: 'refused';
      readonly path: 'on' | 'match' | 'windowMs' | 'untilMs';
      readonly reason: string;
    };

export interface WaitView {
  readonly waitID: string;
  readonly on: string;
  readonly match: JsonValue;

  // false while nothing offers the trigger, or the waiter may not wait for it.
  readonly canFire: boolean;
  readonly broken: WaitBreak | null;

  // Its trigger comes only once, so nothing more follows the firing it waits for.
  readonly comesOnce: boolean;

  // When it may next fire, or null when what it waits for has no time that is known ahead.
  readonly nextAtMs: number | null;
}

export interface Waits {
  readonly set: (wired: WiredTx, wait: NewWait) => Promise<SetWait>;

  // Why set would refuse the wait now, or null.
  readonly check: (
    wired: WiredRead,
    wait: NewWait,
  ) => Promise<Extract<SetWait, { readonly kind: 'refused' }> | null>;
  readonly stop: (wired: WiredTx, key: string) => Promise<void>;

  // null for no wait under the key, or one whose match was forgotten.
  readonly read: (wired: WiredRead, key: string) => Promise<WaitView | null>;
}

export type { ThreadsScope, ThreadsTables } from './schema/types.ts';
