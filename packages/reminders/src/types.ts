import type { Feature, JsonObject, Operation, Ref, WriteTx } from '@heynixie/core';

// Ports. Reminders declares the shapes it needs; the distribution passes scheduling's timers and
// conversation's receiver, which match them structurally.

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
}

export interface Timers {
  readonly at: (tx: WriteTx, timer: TimerDraft) => unknown;
  readonly cancel: (tx: WriteTx, key: string) => unknown;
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

export type DueHandler = (tx: WriteTx, due: Due) => DueResult;

export interface DeliveryItem {
  readonly key: string;
  readonly text: string;

  // The record the text is copied from, so erasing it erases the copy too.
  readonly source: Ref;
}

// wait means the receiver did not take the item; the occurrence stays due.
export type Received =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

export type Deliver = (tx: WriteTx, item: DeliveryItem) => Received;

// State.

// scheduled: waiting for its time. waiting: the receiver asked to wait. failing: the receiver
// threw; scheduling keeps retrying until it is delivered, rescheduled or cancelled.
export type ReminderState = 'scheduled' | 'waiting' | 'failing' | 'delivered' | 'cancelled';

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

export interface ReminderRow {
  readonly reminder_id: string;
  readonly occurrence_id: string;
  readonly owner_id: string;
  readonly set_event_id: string;
  readonly due_at_ms: number;
  readonly state: ReminderState;
  readonly attempts: number;
  readonly last_reason_event_id: string | null;
  readonly receipt_event_id: string | null;
  readonly created_at_ms: number;
  readonly settled_at_ms: number | null;
}

// Operations.

export interface SetReminderInput {
  readonly text: string;
  readonly dueAtMs: number;
}

export type SetReminderOutput =
  | {
      readonly kind: 'set';
      readonly reminderID: string;
      readonly occurrenceID: string;
      readonly dueAtMs: number;
    }
  | { readonly kind: 'in-the-past'; readonly nowMs: number };

export interface ListRemindersInput {
  // upcoming (the default): not yet delivered or cancelled. all: every reminder, settled ones too.
  readonly include?: 'upcoming' | 'all';
}

export interface RescheduleReminderInput {
  readonly reminderID: string;
  readonly dueAtMs: number;
}

export type RescheduleReminderOutput =
  | {
      readonly kind: 'rescheduled';
      readonly reminderID: string;
      readonly occurrenceID: string;
      readonly dueAtMs: number;
    }
  | { readonly kind: 'in-the-past'; readonly nowMs: number }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'delivered' }
  | { readonly kind: 'cancelled' };

export interface ReminderIDInput {
  readonly reminderID: string;
}

export type CancelReminderOutput =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'delivered' }
  | { readonly kind: 'already-cancelled' };

export type ForgetReminderOutput = { readonly kind: 'forgotten' } | { readonly kind: 'not-found' };

export interface ReminderOperations {
  readonly 'reminders.set': Operation<SetReminderInput, SetReminderOutput>;
  readonly 'reminders.list': Operation<ListRemindersInput, ReminderView[]>;
  readonly 'reminders.reschedule': Operation<RescheduleReminderInput, RescheduleReminderOutput>;
  readonly 'reminders.cancel': Operation<ReminderIDInput, CancelReminderOutput>;
  readonly 'reminders.forget': Operation<ReminderIDInput, ForgetReminderOutput>;
}

export interface ReminderOptions {
  readonly timers: Timers;
  readonly deliver: Deliver;
}

export interface Reminders extends Feature<ReminderOperations> {
  // The distribution passes it to scheduling as the handler for topic 'reminders'.
  readonly onDue: DueHandler;
}

// Events. Every event's subject is { type: 'reminder', id: reminderID }. These payloads are the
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
