import type {
  ActionOrigin,
  JsonValue,
  ReadTx,
  Scope,
  SubjectRef,
  UseLimit,
  WiredPort,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import type { typeKey } from '../messages/type-key.ts';
import type { OperationsFor } from '../runs/pick-allowed.ts';
import type { ThreadsTables, WaitOwner } from '../schema/types.ts';
import type { AnyMessageType, Delivered, Delivery, MessageType, ThreadsScope } from '../types.ts';
import type { KnownTriggers, Waiter } from './collect-triggers.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';

// Something that can happen, as the feature that notices it offers it. Others know it as
// <feature>.<name>, and the capabilities table names it so in a kind's column.
export interface Trigger<Match = unknown, V = unknown> {
  // When it fires, for whoever chooses one.
  readonly description: string;

  // What a wait may ask for, such as a sender.
  readonly match: z.ZodType<Match>;

  // What a firing is worth while the waiter's last run still works: skip drops it, count delivers it,
  // and wait keeps it for the source to fire again. The waiter hears it and decides. A thread that
  // hears its own wait reads every firing after its step.
  readonly whileRunning: 'skip' | 'count' | 'wait';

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

// A wait as the feature that offers its trigger hears of it once it is set.
export interface NewlySetWait extends Wait {
  // What it serves, such as a task. Whatever the feature keeps for the wait copies them too.
  readonly copies: readonly SubjectRef[];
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

// What a wait set now may just have missed.
export type AskedRecent<Offers extends TriggerMap> = AskedWait<Offers> & {
  readonly sinceMs: number;
  readonly limit: number;

  // Leave out what these don't allow, as a firing's uses would.
  readonly onlyUses: readonly UseLimit[];
};

// One thing a new wait just missed, by the trigger's name without the feature's. Read its words with
// readPayload or readPayloads, so that forgetting them erases them from the action's result too.
export type RecentOf<Offers extends TriggerMap> = {
  readonly [Name in keyof Offers & string]: {
    readonly atMs: number;
    readonly name: Name;
    readonly value: MessageOf<Offers[Name]>;

    // For whoever passes the words on, such as in a message.
    readonly copies: readonly SubjectRef[];
  };
}[keyof Offers & string];

export interface OfferOptions<S extends Scope, Offers extends TriggerMap> {
  // By name, without the feature's.
  readonly offers: Offers;

  // Why nobody can wait for this now, in a sentence that says what to change, or null, such as for a
  // time that has passed. Asked for a match that fits the trigger's shape, before anything is kept.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every offer as one type and hands each only a match its own schema read
  checkWait?(tx: ReadTx<S>, asked: AskedWait<Offers>): Promise<string | null>;

  // The first time at which nobody can wait for this any more, such as one time once it comes, or null
  // for none. A card that asks for the wait closes then.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every offer as one type and hands each only a match its own schema read
  pickExpiresAtMs?(asked: AskedWait<Offers>): number | null;

  // What a new wait has just missed, newest first. Runs in the commit that sets the wait, which
  // delivers none of it.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every offer as one type and hands each only a match its own schema read
  readRecent?(tx: ReadTx<S>, asked: AskedRecent<Offers>): Promise<readonly RecentOf<Offers>[]>;

  // What the match is about, such as an account or a mail thread. Forgetting any of them ends the
  // wait.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every offer as one type and hands each only a match its own schema read
  readCopies?(tx: ReadTx<S>, asked: AskedWait<Offers>): Promise<readonly SubjectRef[]>;

  // What a wait asks for, in words the user reads, such as "every Monday at 09:00". zone is the
  // user's IANA zone. Left out, or null, the feature has no words for it.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every offer as one type and hands each only a match its own schema read
  readMatchWords?(tx: ReadTx<S>, asked: AskedWait<Offers>, zone: string): Promise<string | null>;

  // Somebody waits from now on, or asks for something else under the same wait. Runs in the
  // setter's commit, as the feature, such as to set a timer for the wait. Setting a wait again with
  // the same match calls it only for a wait that was broken.
  readonly onWaitSet?: (tx: WriteTx<S>, wait: NewlySetWait) => Promise<void>;

  // When a wait may next fire, where the feature knows that ahead, or null.
  readonly readNextAtMs?: (tx: ReadTx<S>, wait: Wait) => Promise<number | null>;

  // Nothing hears under the wait any more: it was stopped or forgotten, heard its last firing, or
  // ended 7 days ago, until which it still hears late news. Runs in the stopper's commit, as the
  // feature.
  readonly onWaitStopped?: (tx: WriteTx<S>, wait: StoppedWait) => Promise<void>;
}

export interface Firing<Match = unknown, V = unknown> {
  // When it happened, or the latest it can have. A wait set later doesn't hear it.
  readonly atMs: number;

  // The earliest it can have happened, atMs when left out. A wait that ended by then doesn't hear it,
  // however late it is fired.
  readonly fromMs?: number;

  // What a wait must be allowed to use to hear it, such as one connected account.
  readonly uses?: readonly SubjectRef[];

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

// busy: a waiter of a trigger with whileRunning 'wait' still works, and heard nothing. Fire the same
// key again later. Every other wait that matched has heard it.
export type FireResult = { readonly kind: 'fired' } | { readonly kind: 'busy' };

// A wait that a feature sets for whoever asked it to act.
export interface AskerWait<Name extends string = string> {
  // The offering feature's own key, kept in the clear, so it holds no part of the match.
  readonly key: string;

  // The trigger's name, without the feature's.
  readonly name: Name;
  readonly match: JsonValue;
  readonly windowMs?: number;

  // Forgetting any of them ends the wait.
  readonly copies?: readonly SubjectRef[];
}

// no-asker: no thread asked, or the one that did has ended for good.
export type SetWaitForAsker = SetWait | { readonly kind: 'no-asker' };

export interface OfferedTriggers<Offers extends TriggerMap> {
  // Finds each wait that hears the firing, and delivers the message to the thread its waiter names,
  // in the caller's transaction. A thread that can't take it opens nothing, and the caller's work
  // goes on.
  readonly fire: <Name extends keyof Offers & string>(
    wired: WiredTx,
    name: Name,
    firing: Firing<MatchOf<Offers[Name]>, MessageOf<Offers[Name]>>,
  ) => Promise<FireResult>;

  // Sets a wait for one of the feature's triggers for the last thread in the action's cause, such as
  // for a reply to its mail. It has no end until limitWaitForAsker gives it one, and hears by the
  // thread's column and the action's onlyUses. What its task run was narrowed to doesn't count.
  readonly setWaitForAsker: <Name extends keyof Offers & string>(
    wired: WiredTx,
    action: Pick<ActionOrigin, 'cause' | 'onlyUses'>,
    wait: AskerWait<Name>,
  ) => Promise<SetWaitForAsker>;

  // Each does nothing when no such wait stands.
  readonly limitWaitForAsker: (wired: WiredTx, key: string, untilMs: number) => Promise<void>;
  readonly stopWaitForAsker: (wired: WiredTx, key: string) => Promise<void>;

  // Whether whoever acts may stop a wait for one of this feature's triggers, as its waiter says. An
  // operation that changes what a wait hears, such as one that skips a time, asks this first. false
  // for a wait that nixie doesn't know or that is over, or one for another feature's trigger.
  readonly mayStop: (
    wired: WiredRead,
    waitID: string,
    by: Pick<ActionOrigin, 'actor' | 'cause' | 'mayUse'>,
  ) => Promise<boolean>;
}

// The waiter's own key, as it set the wait, with what the trigger is worth while its run works.
export interface Fired {
  readonly key: string;
  readonly waitID: string;
  readonly whileRunning: Trigger['whileRunning'];

  // When what fired was due, where that is not when it came, such as a time that came late, or null.
  readonly dueAtMs: number | null;

  // Nothing more can come for the wait, which stops once onFired returns, so the waiter may end what
  // it kept the wait for.
  readonly isLast: boolean;
}

// Why a wait can't fire: what it asks for no longer fits the trigger, the feature that offers it has
// gone for longer than sourceGoneMs, a thread refused what it fired, or its last firing came while
// the waiter might not hear the trigger. A forgotten match ends the wait for good.
export type WaitBreak = 'match' | 'source-gone' | 'refused' | 'missed' | 'forgotten';

export interface BrokenWait {
  readonly key: string;
  readonly waitID: string;
  readonly reason: WaitBreak;
}

export interface WaitUseOptions<S extends Scope> {
  // Picks the thread that hears a firing, which it may open here, or null for none. The delivery
  // goes in the same commit, and a thread that refuses it takes back what this wrote. busy keeps the
  // firing of a trigger with whileRunning 'wait' for later, and takes back what this wrote too.
  readonly onFired: (
    tx: WriteTx<S>,
    fired: Fired,
  ) => Promise<string | null | { readonly kind: 'busy' }>;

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
  // The waiter's own key, kept in the clear, so it holds no part of the match. The same key again
  // asks for something else, and keeps the wait when its trigger is the same.
  readonly key: string;
  readonly when: When;

  // The action's cause. Its last thread is a ceiling on what the wait may hear, as a starter is.
  // A stop of any of it stops the wait from hearing.
  readonly cause: readonly SubjectRef[];

  // Narrows what the wait may hear, as a run's operations narrow a run.
  readonly operations?: readonly string[];

  // The only things of a type that a firing it hears may use, as tx.action.onlyUses gives them.
  readonly onlyUses?: readonly UseLimit[];

  // Forgetting any of them erases what the wait asks for, and the wait stops firing.
  readonly copies?: readonly SubjectRef[];

  // At most one wake in this time. A firing sooner is delivered at once, and wakes the thread once
  // the window passes.
  readonly windowMs?: number;

  // It hears nothing that happened at or after it, and for 7 days still hears late news from before.
  readonly untilMs?: number;
}

export interface Recent {
  readonly atMs: number;

  // The stored name of the message type that value is of.
  readonly type: string;
  readonly value: JsonValue;
  readonly copies: readonly SubjectRef[];

  // The type itself, which words the value.
  readonly [typeKey]: AnyMessageType;
}

export type SetWait =
  | {
      readonly kind: 'set';
      readonly waitID: string;

      // What it just missed, newest first. The wait delivers none of it.
      readonly recent: readonly Recent[];
    }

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
  readonly broken: Exclude<WaitBreak, 'forgotten'> | null;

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

  // The first time at which nobody can wait for this any more, or null for none. An operation that sets
  // the wait expires then.
  readonly pickExpiresAtMs: (when: When) => number | null;
  readonly stop: (wired: WiredTx, key: string) => Promise<void>;

  // What someone waits for, in words the user reads. null while nothing offers the trigger, once the
  // match no longer fits it, or when the feature that offers it has no words for the match.
  readonly describe: (wired: WiredRead, when: When) => Promise<string | null>;

  // null for no wait under the key, one past its end, or one whose match was forgotten.
  readonly read: (wired: WiredRead, key: string) => Promise<WaitView | null>;
}

export type WaitRow = Selectable<ThreadsTables['threads_waits']>;

export type Refused = Extract<SetWait, { readonly kind: 'refused' }>;

// Under what a wait is kept. Each kind of owner has keys of its own.
export interface OwnedKey {
  readonly owner: WaitOwner;
  readonly feature: string;
  readonly key: string;
}

// A wait as whoever sets it asks for it, before anything is kept.
export interface WaitDraft extends OwnedKey {
  // The thread that hears it, or null when the waiter picks one at each firing.
  readonly threadID: string | null;
  readonly when: When;
  readonly grant: WaitGrant;
  readonly cause: readonly SubjectRef[];
  readonly copies: readonly SubjectRef[];
  readonly windowMs: number | undefined;
  readonly untilMs: number | undefined;
}

// What the distribution sets for every wait.
export interface WaitDefaults {
  // How often at most a wait that a thread sets wakes the thread, when it names no window.
  readonly windowMs: number;

  // How far back a new wait looks for what it just missed, and how much of that it gives.
  readonly recentMs: number;
  readonly recentCount: number;
}

// Words a recent match as its message would read on the thread, or null to leave them to its type.
export type WordRecent = (
  wired: WiredRead,
  recent: Recent,
  threadID: string,
) => Promise<string | null>;

// Who hears a firing: a waiter, which names the thread, or the thread itself.
export type HearTarget =
  | { readonly kind: 'waiter'; readonly waiter: Waiter; readonly fired: Fired }
  | { readonly kind: 'thread'; readonly threadID: string };

// One wait's hearing of a firing.
export interface HearRequest {
  readonly target: HearTarget;

  // The feature that offers the trigger, and its message type's stored name.
  readonly sender: string;
  readonly type: string;
  readonly delivery: Delivery<JsonValue>;
}

export type Heard =
  | { readonly kind: 'skipped' }
  | { readonly kind: 'busy' }
  | {
      readonly kind: 'delivered';
      readonly threadID: string;
      readonly delivered: Extract<Delivered, { readonly kind: 'accepted' }>;
    }
  | {
      readonly kind: 'refused';
      readonly threadID: string;
      readonly refused: Exclude<Delivered, { readonly kind: 'accepted' }>['kind'];
    };

export interface BrokenNotice {
  readonly waitID: string;
  readonly on: string;
  readonly reason: Exclude<WaitBreak, 'forgotten'>;
}

export interface TriggerDeps {
  readonly operationsFor: OperationsFor;

  // Every trigger offered and every waiter, known once the service starts.
  readonly getKnown: () => KnownTriggers;

  // The user's IANA zone.
  readonly readZone: (tx: ReadTx<ThreadsScope>) => Promise<string>;

  // Runs the waiter's onFired and the delivery in a savepoint of their own, which a refused
  // delivery rolls back.
  readonly hear: WiredPort<[request: HearRequest], Heard>;

  // Tells a thread, and wakes it, that a wait of its own can no longer fire.
  readonly tellBroken: WiredPort<[threadID: string, broken: BrokenNotice], void>;
  readonly waits: WaitDefaults;

  // Left out, a recent match has the words of its message's type.
  readonly wordRecent?: WordRecent;
}
