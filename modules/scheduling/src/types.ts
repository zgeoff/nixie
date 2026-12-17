import type { JsonObject, NewEvent, SubjectRef, WiredPort } from '@heynixie/kernel';

export interface TimerDraft {
  // Starts with `<topic>/`, so one topic can never replace or cancel another topic's timer.
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;

  // IDs only. Scheduling keeps it until the timer fires and hands it back in Due.
  readonly payload: JsonObject;

  // The caller's subject that this timer serves. Each timer event names it as a copy, so forgetting
  // that subject erases the timer's events too.
  readonly copies?: SubjectRef;
}

export type TimerReferences = NonNullable<NewEvent['references']>;

export type SetTimer =
  | { readonly kind: 'set' }
  | { readonly kind: 'replaced' }
  | { readonly kind: 'already-fired' };

export type CancelTimer = { readonly kind: 'cancelled' } | { readonly kind: 'not-pending' };

// Scheduling's own ports, run in the caller's transaction. Before the key fires, the same key
// replaces the pending timer. After it fires, nothing changes.
export interface Timers {
  readonly at: WiredPort<[timer: TimerDraft], SetTimer>;
  readonly cancel: WiredPort<[key: string], CancelTimer>;
}

export interface Due {
  readonly key: string;
  readonly topic: string;

  // The time the timer was set for, never moved by a retry.
  readonly dueAtMs: number;

  // 1 on the first try. A crash before commit repeats the same attempt.
  readonly attempt: number;
  readonly payload: JsonObject;
}

export type DueResult =
  | { readonly kind: 'done' }
  | { readonly kind: 'retry'; readonly reason: string };

// The receiving feature's port, run inside the transaction that marks the timer fired. A throw
// rolls back only the handler's own writes, and the timer is tried again later.
export type DueHandler = WiredPort<[due: Due], DueResult>;

// Scheduling's port around a handler, which checks what the handler returned.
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
  copies_type: string | null;
  copies_id: string | null;
}

export interface SchedulingTables {
  scheduling_timers: TimerTable;
}

export interface SchedulingScope {
  readonly name: 'scheduling';
  readonly tables: SchedulingTables;
  readonly subjects: 'scheduling.timer';
}

// A timer as scheduling's table holds it.
export interface TimerRow {
  readonly key: string;
  readonly topic: string;
  readonly setEventID: string;
  readonly dueAtMs: number;
  readonly nextTryAtMs: number;
  readonly attempts: number;
  readonly state: TimerState;
  readonly copies: SubjectRef | null;
}

// The outcome of one call to a handler, as the delivery saw it.
export type HandlerOutcome =
  | { readonly kind: 'returned'; readonly value: DueResult }
  | { readonly kind: 'threw'; readonly error: string };
