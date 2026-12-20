import type { Deliver } from '@heynixie/agent';
import type { Actor } from '@heynixie/kernel';
import type { FeatureTimers } from '@heynixie/timers';

// Ports. Reminders declares the shapes it needs; the distribution passes the conversation's
// receiver, which matches it structurally.

export interface ReminderOccurrence {
  readonly reminderID: string;
  readonly occurrenceID: string;
  readonly dueAtMs: number;
}

// What a reminder needs of the timers service: a time it can set, move and take back.
export type ReminderTimers = Pick<FeatureTimers, 'at' | 'cancel'>;

export interface ReminderOptions {
  readonly deliver: Deliver;

  // The owner's IANA zone, read as each reminder is delivered, for the time a late one was set for.
  readonly readZone: () => string;

  // Whether an actor sees every reminder, as the owner does, or only the ones it set.
  readonly seesAll: (actor: Actor) => boolean;
}

// State.

// scheduled: waiting for its time. waiting: the receiver asked to wait. failing: the receiver
// threw; the timer keeps retrying until it is delivered, rescheduled or cancelled.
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
