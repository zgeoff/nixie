import type { JsonObject, WriteTx } from '@heynixie/core';

export interface TimerDraft {
  // Starts with `<topic>/`, so one topic can never replace or cancel another topic's timer.
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;

  // IDs only. Scheduling keeps it until the timer fires and hands it back in Due.
  readonly payload: JsonObject;
}

export type SetTimer =
  | { readonly kind: 'set' }
  | { readonly kind: 'replaced' }
  | { readonly kind: 'already-fired' };

export type CancelTimer = { readonly kind: 'cancelled' } | { readonly kind: 'not-pending' };

export interface Timers {
  // Before the key fires, the same key replaces the pending timer. After it fires, nothing changes.
  readonly at: (tx: WriteTx, timer: TimerDraft) => SetTimer;
  readonly cancel: (tx: WriteTx, key: string) => CancelTimer;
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

// Runs inside the transaction that marks the timer fired. A throw rolls back only the handler's
// own writes, and the timer is tried again later.
export type DueHandler = (tx: WriteTx, due: Due) => DueResult;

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

// A timer as scheduling's table holds it, parsed from its row.
export interface TimerRow {
  readonly key: string;
  readonly topic: string;
  readonly setEventID: string;
  readonly dueAtMs: number;
  readonly nextTryAtMs: number;
  readonly attempts: number;

  // JSON text while pending, null once fired.
  readonly payload: string | null;
  readonly state: TimerState;
}
