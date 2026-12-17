import type { Deliver } from '@heynixie/agent';
import type { Actor, JsonObject, WiredPort } from '@heynixie/kernel';
import type { REMINDER_SUBJECT_TYPE } from './constants.ts';

// Ports. Reminders declares the shapes it needs; the distribution passes scheduling's timers and
// the conversation's receiver, which match them structurally.

export interface ReminderOccurrence {
  readonly reminderID: string;
  readonly occurrenceID: string;
  readonly dueAtMs: number;
}

export interface TimerDraft {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;
  readonly payload: JsonObject;

  // The reminder the timer serves. Each timer event names it as a copy, so forgetting the reminder
  // erases the timer's events with it.
  readonly copies: { readonly type: typeof REMINDER_SUBJECT_TYPE; readonly id: string };
}

export interface Timers {
  readonly at: WiredPort<[timer: TimerDraft], unknown>;
  readonly cancel: WiredPort<[key: string], unknown>;
}

export interface Due {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;

  // 1 on the first try. Scheduling counts every try of this timer, waits and failures alike.
  readonly attempt: number;
  readonly payload: JsonObject;
}

export type DueResult =
  | { readonly kind: 'done' }
  | { readonly kind: 'retry'; readonly reason: string };

export type DueHandler = WiredPort<[due: Due], DueResult>;

export interface ReminderOptions {
  readonly timers: Timers;
  readonly deliver: Deliver;

  // Whether an actor sees every reminder, as the owner does, or only the ones it set.
  readonly seesAll: (actor: Actor) => boolean;
}

// State.

// scheduled: waiting for its time. waiting: the receiver asked to wait. failing: the receiver
// threw; scheduling keeps retrying until it is delivered, rescheduled or cancelled.
export type ReminderState = 'scheduled' | 'waiting' | 'failing' | 'delivered' | 'cancelled';

interface ReminderItemsTable {
  reminder_id: string;
  occurrence_id: string;
  owner_id: string;
  set_event_id: string;
  due_at_ms: number;
  state: ReminderState;
  attempts: number;
  last_reason_event_id: string | null;
  last_reason_seq: number | null;
  receipt_event_id: string | null;
  receipt_seq: number | null;
  created_at_ms: number;
  settled_at_ms: number | null;
}

export interface RemindersTables {
  reminders_items: ReminderItemsTable;
}

export interface RemindersScope {
  readonly name: 'reminders';
  readonly tables: RemindersTables;
  readonly subjects: 'reminders.reminder';
}

export type ReminderRow = Readonly<ReminderItemsTable>;

export interface ReminderView {
  readonly reminderID: string;
  readonly occurrenceID: string;
  readonly ownerID: string;
  readonly text: string;
  readonly dueAtMs: number;
  readonly state: ReminderState;
  readonly attempts: number;
  readonly lastReason: string | null;
  readonly receipt: string | null;
  readonly createdAtMs: number;
  readonly settledAtMs: number | null;
}

export type Parsed<T> =
  | { readonly kind: 'valid'; readonly input: T }
  | { readonly kind: 'invalid'; readonly issue: string };

// Events. Every event's subject is { type: 'reminders.reminder', id: reminderID }. These payloads are the
// public import surface: an importer appends them through the event log and the projection builds
// the same rows a live install would.

export interface ReminderSetPayload {
  readonly reminderID: string;
  readonly occurrenceID: string;
  readonly ownerID: string;
  readonly text: string;
  readonly dueAtMs: number;
}

export interface ReminderRescheduledPayload {
  readonly occurrenceID: string;
  readonly dueAtMs: number;
}

export interface ReminderWaitingPayload {
  readonly occurrenceID: string;
  readonly reason: string;
  readonly attempt: number;
}

export interface ReminderDeliveryFailedPayload {
  readonly occurrenceID: string;
  readonly reason: string;
  readonly attempt: number;
}

export interface ReminderDeliveredPayload {
  readonly occurrenceID: string;

  // null for an occurrence imported as already delivered, which has no receipt in this install.
  readonly receipt: string | null;
  readonly attempt: number;
}

export interface ReminderCancelledPayload {
  readonly occurrenceID: string;
}

export type ReminderEvent =
  | { readonly kind: 'reminders.set'; readonly payload: ReminderSetPayload }
  | { readonly kind: 'reminders.rescheduled'; readonly payload: ReminderRescheduledPayload }
  | { readonly kind: 'reminders.waiting'; readonly payload: ReminderWaitingPayload }
  | { readonly kind: 'reminders.delivery-failed'; readonly payload: ReminderDeliveryFailedPayload }
  | { readonly kind: 'reminders.delivered'; readonly payload: ReminderDeliveredPayload }
  | { readonly kind: 'reminders.cancelled'; readonly payload: ReminderCancelledPayload };

export type ReminderEventKind = ReminderEvent['kind'];
