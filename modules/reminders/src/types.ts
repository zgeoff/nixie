import type { FeatureTimers, ReadZone, Schedule } from '@heynixie/timers';

// When a reminder comes: once, at a time, or again and again.
export type ReminderWhen = { readonly at: number } | { readonly schedule: Schedule };

export interface ReminderContent {
  readonly name: string;
  readonly note: string;
  readonly when: ReminderWhen;
}

// What a reminder needs of the timers service.
export type ReminderTimers = Pick<
  FeatureTimers,
  'at' | 'repeat' | 'cancel' | 'skip' | 'postpone' | 'checkPostpone' | 'readNext'
>;

export interface ReminderOptions {
  // The thread that each reminder comes to, such as the conversation's.
  readonly threadID: string;

  // The user's IANA zone now.
  readonly readZone: ReadZone;

  // The least time between two times of a repeat.
  readonly minGapMinutes: number;

  // The time that a schedule set now counts from, or null for now. Only an import passes it, so a
  // time that came due while it ran still comes.
  readonly readCarriedAfterMs?: () => number | null;
}

export interface ReminderPorts extends Pick<
  ReminderOptions,
  'readZone' | 'minGapMinutes' | 'readCarriedAfterMs'
> {
  readonly timers: ReminderTimers;
}

// State.

export type ReminderState = 'scheduled' | 'delivered' | 'cancelled';

interface ReminderItemsTable {
  reminder_id: string;

  // The newest set or edit, which holds the words and the time.
  content_event_id: string;
  repeats: 0 | 1;

  // A repeat stays scheduled each time it comes.
  state: ReminderState;
  created_at_ms: number;

  // Of the first set, so an edit keeps the place on the list.
  set_seq: number;

  // Of a one-time reminder.
  delivered_at_ms: number | null;

  // JSON: the last 3 times it came, oldest first.
  recent_ms: string;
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

// Events. Every event's subject is the reminder. These payloads are the public import surface: an
// importer appends them through the event log, and the projection builds the same rows a live install
// would.

export type ReminderEvent =
  | { readonly kind: 'reminders.set'; readonly payload: ReminderContent }
  | { readonly kind: 'reminders.edited'; readonly payload: ReminderContent }
  | { readonly kind: 'reminders.delivered' }
  | { readonly kind: 'reminders.cancelled' };

export type ReminderEventKind = ReminderEvent['kind'];
