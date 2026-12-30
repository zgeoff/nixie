import type { JsonObject, NewEvent, SubjectRef, WiredPort, WiredReadPort } from '@heynixie/kernel';
import type { readTimingForUpgrade } from './repeats/read-timing-for-upgrade.ts';
import type { PassReason } from './schedule/pick-due-fire.ts';
import type { RepeatSchedule } from './schedule/types.ts';

export interface TimerDraft {
  // Starts with `<topic>/`, so one topic can never replace or cancel another topic's timer.
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;

  // IDs only. The service keeps it until the timer fires and hands it back in Due.
  readonly payload: JsonObject;

  readonly subjects?: readonly SubjectRef[];
}

export type TimerReferences = NonNullable<NewEvent['references']>;

export type SetTimer =
  | { readonly kind: 'set' }
  | { readonly kind: 'replaced' }
  | { readonly kind: 'already-fired' };

export type CancelTimer = { readonly kind: 'cancelled' } | { readonly kind: 'not-pending' };

// The service's own ports, run in the caller's transaction. Before the key fires, the same key
// replaces the pending timer. After it fires, nothing changes.
export interface Timers {
  readonly readUpgradeTiming: WiredReadPort<[key: string], SavedTiming | null>;
  readonly importTiming: WiredPort<[draft: ImportedTiming], void>;
  readonly at: WiredPort<[timer: TimerDraft], SetTimer>;
  readonly cancel: WiredPort<[key: string], CancelTimer>;

  // A time that repeats. The same key with another schedule replaces it. With the same one it keeps
  // the start date, a skip, a moved time and the next time, and takes the new payload and subjects. The
  // caller checks the schedule first, so a user hears what is wrong with it.
  readonly repeat: WiredPort<[repeat: RepeatDraft], NextTime>;

  // Drops the next time, and keeps the ones after it.
  readonly skip: WiredPort<[key: string], SkipResult>;

  // Moves the next time later, and keeps the ones after it.
  readonly postpone: WiredPort<[key: string, untilMs: number], PostponeResult>;

  // Why postpone would refuse now, or null.
  readonly checkPostpone: WiredReadPort<[key: string, untilMs: number], PostponeRefusal | null>;

  readonly isSameSchedule: WiredReadPort<[key: string, schedule: RepeatSchedule], boolean>;

  // The next times of a repeat, the soonest first, or the one time of a timer that doesn't repeat.
  readonly readNext: WiredReadPort<[key: string, count: number], readonly number[]>;

  // The times of a topic that came late or passed, the newest first, 200 at most.
  readonly readPassed: WiredReadPort<[query: PassedQuery], readonly PassedTime[]>;
}

export type SavedTiming = NonNullable<Awaited<ReturnType<typeof readTimingForUpgrade>>>;

export interface ImportedTiming extends Omit<TimerDraft, 'dueAtMs'> {
  readonly previousKey: string;
  readonly timing: SavedTiming;
}

export interface PassedQuery {
  readonly topic: string;

  // Those due at this time or later.
  readonly sinceMs: number;

  // Those whose key starts with this, or all.
  readonly keyPrefix?: string;
}

// A time that came late, or that passed and never came.
export interface PassedTime {
  readonly key: string;
  readonly dueAtMs: number;

  // null: it never came, and reason says why.
  readonly cameAtMs: number | null;

  // How many earlier times of a repeat went by unheard with it.
  readonly missed: number;
  readonly reason: PassReason | null;
}

export interface RepeatDraft {
  // As a timer's key, and cancelled as one.
  readonly key: string;
  readonly topic: string;

  // Leave out a start date that the user left out, so the same schedule set on another day is the
  // same.
  readonly schedule: RepeatSchedule;
  readonly payload: JsonObject;
  readonly subjects?: readonly SubjectRef[];
}

// null: the schedule has no time left.
export interface NextTime {
  readonly nextAtMs: number | null;
}

export type SkipResult =
  | ({ readonly kind: 'skipped'; readonly skippedMs: number } & NextTime)
  | { readonly kind: 'not-pending' };

export type PostponeResult = { readonly kind: 'postponed' } | PostponeRefusal;

// not-later: at or before the next time by the schedule, wherever that was moved to. too-far: at or
// past the time after it, where skipping says what is meant.
export type PostponeRefusal =
  | { readonly kind: 'not-pending' | 'past' }
  | { readonly kind: 'not-later'; readonly nextAtMs: number }
  | { readonly kind: 'too-far'; readonly followingAtMs: number };

export interface Due {
  readonly key: string;
  readonly topic: string;

  // The time the timer was set for, never moved by a retry.
  readonly dueAtMs: number;

  // 1 on the first try. A crash before commit repeats the same attempt.
  readonly attempt: number;
  readonly payload: JsonObject;

  // The subjects the timer serves, for whoever sets another from this one.
  readonly subjects: readonly SubjectRef[];

  // How many earlier times of a repeat went by unheard, such as while nixie was off.
  readonly missed: number;
}

// wait: whoever would hear the time still works, so it stays due, and the timers look at it again
// within a minute.
export type DueResult =
  | { readonly kind: 'done' }
  | { readonly kind: 'wait' }
  | { readonly kind: 'retry'; readonly reason: string };

// The receiving feature's port, run inside the transaction that marks the timer fired. A throw
// rolls back only the handler's own writes, and the timer is tried again later.
export type DueHandler = WiredPort<[due: Due], DueResult>;

// The service's port around a handler, which checks what the handler returned.
export type DeliverDue = WiredPort<[handler: DueHandler, due: Due], DueResult>;

export interface TimerSetPayload {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;
  readonly payload: JsonObject;
}

export interface TimerCancelledPayload {
  readonly key: string;
  readonly setEventID: string;
}

export interface TimerDeferredPayload {
  readonly key: string;
  readonly setEventID: string;
  readonly attempt: number;
  readonly reason: string;
  readonly retryAtMs: number;
}

export interface TimerFailedPayload {
  readonly key: string;
  readonly setEventID: string;
  readonly attempt: number;
  readonly error: string;
  readonly retryAtMs: number;
}

export interface TimerFiredPayload {
  readonly key: string;
  readonly setEventID: string;
  readonly attempt: number;
}

type TimerState = 'pending' | 'fired';

interface TimerTable {
  key: string;
  topic: string;
  set_event_id: string;
  set_seq: number;
  due_at_ms: number;
  next_try_at_ms: number;
  attempts: number;
  state: TimerState;

  // JSON: the subjects it serves.
  subjects: string;
}

interface RepeatTable {
  key: string;
  topic: string;

  // The event that holds the schedule and the payload.
  set_event_id: string;

  // The newest time handled, or when the repeat was set.
  after_ms: number;

  // The timer key of the newest time by the schedule that fired, was skipped or was passed over, or
  // null before the first. It holds the local date and time, which stay handled in another zone.
  handled_key: string | null;

  // The next time by the schedule, and the timer armed for it, or null when none is left.
  slot_ms: number | null;
  timer_key: string | null;

  // 1 once the user moved it, so the timer's own time stands.
  is_postponed: 0 | 1;

  // The user's zone it was armed in, or null for a schedule in a zone of its own.
  zone: string | null;

  // JSON: the subjects it serves.
  subjects: string;
}

// The times that came late or passed.
interface PassedTable {
  event_id: string;
  topic: string;
  key: string;
  due_at_ms: number;
  came_at_ms: number | null;
  missed: number;
  reason: PassReason | null;
}

export interface TimersTables {
  timers_passed: PassedTable;
  timers_timers: TimerTable;
  timers_repeats: RepeatTable;
}

export interface TimersScope {
  readonly name: 'timers';
  readonly tables: TimersTables;
  readonly subjects: 'timers.timer' | 'timers.repeat';
}

// A timer as the timers table holds it.
export interface TimerRow {
  readonly key: string;
  readonly topic: string;
  readonly setEventID: string;
  readonly dueAtMs: number;
  readonly nextTryAtMs: number;
  readonly attempts: number;
  readonly state: TimerState;
  readonly subjects: readonly SubjectRef[];
}

// The outcome of one call to a handler, as the delivery saw it.
export type HandlerOutcome =
  | { readonly kind: 'returned'; readonly value: DueResult }
  | { readonly kind: 'threw'; readonly error: string };
