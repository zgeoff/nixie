import type { Scope } from '@heynixie/kernel';
import type { ReadZone } from '@heynixie/timers';

export interface TimeOptions {
  // The IANA zone that local time uses, such as Australia/Sydney, read on each call.
  readonly zone: () => string;
}

export interface CreateTimeOptions {
  // The user's IANA zone now, such as Australia/Sydney. Pass timers.create() the same one, which
  // moves each schedule in the user's zone with it.
  readonly readZone: ReadZone;

  // The time that a wait an import sets counts from, so a time missed while the import ran still comes
  // once, or null for any other wait. A running nixie leaves it out.
  readonly readCarriedAfterMs?: () => number | null;
}

export type TriggerName = 'at' | 'repeats';

export interface TimeTables {
  // The timer of each wait that has a time to come.
  time_timers: { wait_id: string; name: TriggerName; timer_key: string };
}

export interface TimeScope extends Scope {
  readonly name: 'time';
  readonly tables: TimeTables;
  readonly subjects: 'time.timer';
}
