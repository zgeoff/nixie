import type {
  JsonValue,
  ReadTx,
  Scope,
  SubjectRef,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { z } from 'zod';

// Something that can happen, as the feature that notices it declares it.
export interface Trigger<Match = unknown> {
  // When it fires, for whoever chooses one.
  readonly description: string;

  // What a wait can ask for, such as a sender.
  readonly match: z.ZodType<Match>;

  // What one that fires while the last run still works is worth: nothing, or a run of its own.
  readonly whileRunning: 'skip' | 'count';
}

// oxlint-disable-next-line typescript/no-explicit-any -- each trigger has a match of its own
export type AnyTrigger = Trigger<any>;

// Which trigger somebody waits for. Whoever waits keeps it and reads neither part.
export interface When {
  readonly on: string;
  readonly match: JsonValue;
}

// A wait as the feature that declared its trigger sees it.
export interface Wait {
  readonly waitID: string;
  readonly on: string;
  readonly match: JsonValue;
}

export interface TriggersOptions<
  S extends Scope,
  Own extends Readonly<Record<string, AnyTrigger>>,
> {
  // By name. Others know each as <feature>.<name>.
  readonly offers: Own;

  // The triggers of what comes and goes while nixie runs, such as a server, by their full names.
  readonly brings?: () => Readonly<Record<string, AnyTrigger>>;

  // Somebody waits from now on, or the same wait asks for something else now.
  readonly waiting?: (tx: WriteTx<S>, wait: Wait) => Promise<void>;
  readonly stopped?: (tx: WriteTx<S>, wait: Wait) => Promise<void>;

  // What a wait comes to now, such as its next time, for a list of what waits.
  readonly describeWait?: (tx: ReadTx<S>, wait: Wait) => Promise<string>;
}

export interface Firing {
  // When it happened. A wait set later than this doesn't hear it.
  readonly atMs: number;

  // Whether it is what a wait asks for. Only the feature that declared it knows.
  readonly fits: (match: JsonValue, waitID: string) => boolean;

  // Nothing more can come of the waits that hear it, so they end.
  readonly isLast?: true;
}

// A thread to tell what happened. Deliver it in the same transaction.
export interface HeardFiring {
  readonly threadID: string;
  readonly waitIDs: readonly string[];
  readonly wake: { readonly atMs: number };
}

export interface Triggers {
  readonly fire: (wired: WiredTx, name: string, firing: Firing) => Promise<readonly HeardFiring[]>;
  readonly readWaits: (wired: WiredRead) => Promise<readonly Wait[]>;
}

export interface Fired {
  // The waiter's own key.
  readonly key: string;
  readonly waitID: string;
  readonly whileRunning: Trigger['whileRunning'];
  readonly isLast: boolean;
}

export interface NewWait {
  // The same key again asks for something else, and keeps the wait when its trigger is the same.
  readonly key: string;
  readonly when: When;

  // The action's cause, which says whose right to the trigger counts.
  readonly cause: readonly SubjectRef[];
  readonly untilMs?: number;

  // At most one wake in this time. What fires sooner waits for it.
  readonly windowMs?: number;
}

export type SetWait =
  | { readonly kind: 'set'; readonly waitID: string }

  // reason names what can be waited for.
  | { readonly kind: 'refused'; readonly path: 'on' | 'match'; readonly reason: string };

export interface WaitView {
  readonly waitID: string;
  readonly on: string;

  // null: nothing offers the trigger now, or the waiter lost the right to it.
  readonly shown: string | null;
}

export interface Waits {
  readonly set: (wired: WiredTx, wait: NewWait) => Promise<SetWait>;

  // Why a wait would be refused, or null.
  readonly check: (
    wired: WiredRead,
    wait: NewWait,
  ) => Promise<Extract<SetWait, { kind: 'refused' }> | null>;
  readonly stop: (wired: WiredTx, key: string) => Promise<void>;
  readonly read: (wired: WiredRead, key: string) => Promise<WaitView | null>;
}

export interface WaitsOptions<S extends Scope> {
  // Picks the thread that hears it, which may be one it opens here. null: nobody does.
  readonly fired: (tx: WriteTx<S>, fired: Fired) => Promise<string | null>;
}

// A trigger as a surface offers it to a model.
export interface TriggerListing {
  readonly on: string;
  readonly description: string;

  // As a JSON Schema.
  readonly match: Readonly<Record<string, unknown>>;
}
