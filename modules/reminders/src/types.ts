import type { WiredPort, WiredRead } from '@heynixie/kernel';
import type { FeatureTimers, ReadZone, Schedule } from '@heynixie/timers';

// When a reminder comes: once, at a time, or again and again.
export type ReminderWhen = { readonly at: number } | { readonly schedule: Schedule };

export interface ReminderContent {
  readonly name: string;
  readonly note: string;
  readonly when: ReminderWhen;
}

export interface ReminderDestination {
  readonly threadID: string;
}

export interface SetReminderInput extends ReminderContent {
  readonly threadID?: string;
}

export interface ReminderArrival {
  readonly name: string | null;
  readonly note: string | null;
  readonly setFor: string;
  readonly late: string | null;
}

export interface ReminderDelivery extends ReminderDestination {
  readonly key: string;
  readonly reminderID: string;
  readonly dueAtMs: number;
  readonly value: ReminderArrival;
}

export interface ReminderAddressing {
  readonly threadSubjectType: `${string}.${string}`;
  readonly readLegacyDestination: (wired: WiredRead) => Promise<ReminderDestination | null>;
  readonly readThreadUnavailable: (wired: WiredRead, threadID: string) => Promise<string | null>;
  readonly deliver: WiredPort<[delivery: ReminderDelivery], void>;
  readonly writeHeldNotice?: WiredPort<
    [notice: { readonly key: string; readonly reason: string }],
    void
  >;
}

export interface ReminderOptions {
  // The conversation inbox for a distribution with a single reminder destination.
  readonly threadID: string;
  readonly addressing?: ReminderAddressing;

  // The user's IANA zone now.
  readonly readZone: ReadZone;

  // Sends the words to the user's phone, in the commit that delivers a reminder. Left out, a due
  // reminder sends none.
  readonly notify?: WiredPort<[text: string], unknown>;
}

export interface ReminderPorts extends Pick<ReminderOptions, 'readZone' | 'addressing' | 'notify'> {
  readonly timers: Pick<
    FeatureTimers,
    | 'at'
    | 'repeat'
    | 'cancel'
    | 'skip'
    | 'postpone'
    | 'checkPostpone'
    | 'readNext'
    | 'isSameSchedule'
  >;
}

// State.

type ReminderState = 'scheduled' | 'delivered' | 'cancelled';

interface ReminderItemsTable {
  reminder_id: string;

  // The newest set or edit, which holds the words and the time.
  content_event_id: string;
  thread_id: string | null;
  held_reason: string | null;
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

// Every event's subject is the reminder.

export type ReminderEvent =
  | { readonly kind: 'reminders.destination-imported'; readonly payload: ReminderDestination }
  | {
      readonly kind: 'reminders.set';
      readonly payload: ReminderContent & {
        readonly destination?: ReminderDestination | undefined;
      };
    }
  | { readonly kind: 'reminders.edited'; readonly payload: ReminderContent }
  | { readonly kind: 'reminders.delivered' }
  | { readonly kind: 'reminders.cancelled' }
  | { readonly kind: 'reminders.held'; readonly payload: { readonly reason: string } };

export type ReminderEventKind = ReminderEvent['kind'];
