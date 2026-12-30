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
import type { DeliveryRequest } from '../messages/write-delivery.ts';
import type { OperationsFor } from '../runs/pick-allowed.ts';
import type { ThreadsTables, WaitOwner } from '../schema/types.ts';
import type { AnyMessageType, Delivered, MessageType, ThreadsScope } from '../types.ts';
import type { KnownTriggers } from './collect-triggers.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';

// Something that can happen, as the feature that notices it offers it. Others know it as
// <feature>.<name>, and the capabilities table names it so in a kind's column.
export interface Trigger<Match = unknown, V = unknown> {
  // When it fires, for whoever chooses one.
  readonly description: string;

  // What a wait may ask for, such as a sender.
  readonly match: z.ZodType<Match>;

  // It comes once for each wait, such as one time. Left out, it may come again.
  readonly comesOnce?: true;

  // The type of the message a firing delivers, which a threads.messages.use() of the same feature
  // declares.
  readonly message: MessageType<V>;
}

// oxlint-disable-next-line typescript/no-explicit-any -- each trigger has a match and a message of its own
export type AnyTrigger = Trigger<any, any>;

export type TriggerMap = Readonly<Record<string, AnyTrigger>>;

// A trigger as a caller that may wait for it sees it: when it fires, and the JSON Schema of what a
// wait may ask of it. A match no JSON Schema can show takes any value here, and the wait still
// checks it.
export interface TriggerListing {
  readonly on: string;
  readonly description: string;
  readonly match: Readonly<Record<string, unknown>>;
}

// Which trigger a wait is for, by its full name, and what it asks for.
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
  // The subjects whose holds the timer checks.
  readonly subjects: readonly SubjectRef[];
}

// A wait that ended, as the feature that offers its trigger sees it. match is undefined if the
// wait itself was forgotten.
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

export type RecentOf<Offers extends TriggerMap> = {
  readonly [Name in keyof Offers & string]: {
    readonly atMs: number;
    readonly name: Name;
    readonly value: MessageOf<Offers[Name]>;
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

  // What a wait asks for, in words the user reads, such as "every Monday at 09:00". zone is the
  // user's IANA zone. Left out, or null, the feature has no words for it.
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so the service holds every offer as one type and hands each only a match its own schema read
  readMatchWords?(tx: ReadTx<S>, asked: AskedWait<Offers>, zone: string): Promise<string | null>;

  // Somebody waits from now on, or asks for something else under the same wait. Runs in the
  // setter's commit, as the feature, such as to set a timer for the wait. Setting a wait again with
  // the same match calls it only for a wait that was broken.
  readonly onWaitSet?: (tx: WriteTx<S>, wait: NewlySetWait) => Promise<void>;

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
  // in the same commit. One that couldn't hear this, or whose thread refused it, stays and is marked
  // broken. Left out, more may come.
  readonly isLast?: (waitID: string) => boolean;

  // What each thread that hears it is told. A wait hears one key once.
  readonly message: {
    readonly key: string;
    readonly value: V;

    // When it was due, where that is not when it came.
    readonly dueAtMs?: number;
  };
}

type MatchOf<T> = T extends { readonly match: z.ZodType<infer Match> } ? Match : never;

type MessageOf<T> = T extends { readonly message: MessageType<infer V> } ? V : never;

// A wait that a feature sets for whoever asked it to act.
export interface AskerWait<Name extends string = string> {
  // The offering feature's own key, kept in the clear, so it holds no part of the match.
  readonly key: string;

  // The trigger's name, without the feature's.
  readonly name: Name;
  readonly match: JsonValue;
  readonly windowMs?: number;
}

// no-asker: no thread asked, or the one that did has ended for good.
export type SetWaitForAsker = SetWait | { readonly kind: 'no-asker' };

export interface OfferedTriggers<Offers extends TriggerMap> {
  // Finds each wait that hears the firing, and delivers the message to its thread, in the
  // caller's transaction. A thread that can't take it opens nothing, and the caller's work
  // goes on.
  readonly fire: <Name extends keyof Offers & string>(
    wired: WiredTx,
    name: Name,
    firing: Firing<MatchOf<Offers[Name]>, MessageOf<Offers[Name]>>,
  ) => Promise<void>;

  // Sets a wait for one of the feature's triggers for the last thread in the action's cause, such as
  // for a reply to its mail. It has no end until limitWaitForAsker gives it one, and hears by the
  // thread's column and the action's onlyUses.
  readonly setWaitForAsker: <Name extends keyof Offers & string>(
    wired: WiredTx,
    action: Pick<ActionOrigin, 'cause' | 'onlyUses'>,
    wait: AskerWait<Name>,
  ) => Promise<SetWaitForAsker>;

  // Each does nothing when no such wait stands.
  readonly limitWaitForAsker: (wired: WiredTx, key: string, untilMs: number) => Promise<void>;
  readonly stopWaitForAsker: (wired: WiredTx, key: string) => Promise<void>;

  // Whether whoever acts may stop a wait for one of this feature's triggers. An
  // operation that changes what a wait hears, such as one that skips a time, asks this first. false
  // for a wait that nixie doesn't know or that is over, or one for another feature's trigger.
  readonly mayStop: (
    wired: WiredRead,
    waitID: string,
    by: Pick<ActionOrigin, 'actor' | 'cause' | 'mayUse'>,
  ) => Promise<boolean>;
}

// Why a wait can't fire: what it asks for no longer fits the trigger, the feature that offers it has
// been gone for an hour, a thread refused what it fired, or its last firing came while the wait might
// not hear the trigger.
export type WaitBreak = 'match' | 'source-gone' | 'refused' | 'missed';

export interface Recent {
  readonly atMs: number;

  // The stored name of the message type that value is of.
  readonly type: string;
  readonly value: JsonValue;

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

export type WaitRow = Selectable<ThreadsTables['threads_waits']>;

export type Refused = Extract<SetWait, { readonly kind: 'refused' }>;

// Under what a new wait is kept. Each kind of owner has keys of its own.
export interface OwnedKey {
  readonly owner: Exclude<WaitOwner, 'waiter'>;
  readonly feature: string;
  readonly key: string;
}

// A wait as whoever sets it asks for it, before anything is kept.
export interface WaitDraft extends OwnedKey {
  // The thread that hears it.
  readonly threadID: string;
  readonly when: When;
  readonly grant: WaitGrant;
  readonly cause: readonly SubjectRef[];
  readonly subjects: readonly SubjectRef[];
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

export interface BrokenNotice {
  readonly waitID: string;
  readonly on: string;
  readonly reason: WaitBreak;
}

export interface TriggerDeps {
  readonly operationsFor: OperationsFor;
  readonly targets?: TriggerTargets;

  // Every trigger offered, known once the service starts.
  readonly getKnown: () => KnownTriggers;

  // The user's IANA zone.
  readonly readZone: (tx: ReadTx<ThreadsScope>) => Promise<string>;

  readonly deliver: WiredPort<[request: DeliveryRequest], Delivered>;

  // Tells a thread, and wakes it, that a wait of its own can no longer fire.
  readonly tellBroken: WiredPort<[threadID: string, broken: BrokenNotice], void>;
  readonly waits: WaitDefaults;

  // Left out, a recent match has the words of its message's type.
  readonly wordRecent?: WordRecent;
}

interface ClientTriggerTarget {
  readonly threadID: string;
  readonly action: ActionOrigin;
}

interface ImportedTriggerBrief {
  readonly waitID: string;
  readonly inboxID: string;
  readonly briefID: string;
}

interface FiringWait {
  readonly on: string;
  readonly inboxID: string;
}

export interface TriggerTargets {
  readonly readHeldLegacyStarts?: (
    wired: WiredRead,
  ) => Promise<readonly { readonly waitID: string; readonly reason: string }[]>;
  readonly writeImportedBrief?: (wired: WiredTx, input: ImportedTriggerBrief) => Promise<void>;
  readonly threadSubjectType: `${string}.${string}`;
  readonly readClientInbox: (
    wired: WiredRead,
    request: ClientTriggerTarget,
  ) => Promise<
    | { readonly kind: 'found'; readonly inboxID: string }
    | { readonly kind: 'refused'; readonly reason: string }
  >;
  readonly readPublicThreadID: (wired: WiredRead, inboxID: string) => Promise<string | null>;

  // Every inbox that a firing of the wait reaches. Left out, the wait's own alone.
  readonly readHearers?: (wired: WiredRead, wait: FiringWait) => Promise<readonly string[]>;
}
