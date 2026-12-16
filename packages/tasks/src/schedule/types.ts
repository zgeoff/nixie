export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type ByDay = Weekday | { readonly day: Weekday; readonly nth?: number };

// Both ends included. An until before from runs past midnight.
export interface Hours {
  readonly from: string;
  readonly until: string;
}

export type Frequency = 'minutely' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';

// Shaped after the recurrence rule of RFC 5545.
export interface Repeat {
  readonly frequency: Frequency;
  readonly interval?: number;
  readonly byDay?: readonly ByDay[];
  readonly byMonthDay?: readonly number[];
  readonly byMonth?: readonly number[];
  readonly at?: readonly string[];
  readonly starts?: string;
}

export type CatchUp = 'once' | 'skip';

export interface RepeatSchedule {
  readonly repeat: Repeat;
  readonly hours?: Hours;

  // An IANA zone, or owner for the owner's zone.
  readonly zone: string;
  readonly catchUp: CatchUp;
}

// The shape of a v1 schedule written before the repeat shape. Only an import writes it.
export interface LegacySchedule {
  readonly every: 'day' | 'week' | 'hour' | { readonly minutes: number };
  readonly at?: string;
  readonly on?: Weekday;
  readonly window?: Hours;
  readonly idleMinutes?: number;
  readonly zone: string;
  readonly catchUp: CatchUp;
}

export type Schedule = RepeatSchedule | LegacySchedule;

// A one-shot at an instant with its offset, or a repeating schedule.
export type Trigger = { readonly at: string } | { readonly schedule: Schedule };

// What a legacy schedule needs beyond its repeat, so it fires at the same times as in v1.
export interface LegacyTraits {
  // minute schedules counted from the epoch, not from the start of a local day
  readonly isEpochAnchored: boolean;

  // the old window fired once, at its start, and let a late fire through until its end
  readonly isOncePerWindow: boolean;
  readonly idleMinutes: number | null;
}

export interface NormalizedSchedule {
  readonly repeat: Repeat;
  readonly hours: Hours | null;
  readonly zone: string;
  readonly catchUp: CatchUp;

  // null for a schedule in the repeat shape
  readonly legacy: LegacyTraits | null;
}

export interface NextFire {
  readonly scheduledFor: number;

  // the end of the window of a legacy window schedule, else null
  readonly until: number | null;
  readonly dedupeKey: string;
}
