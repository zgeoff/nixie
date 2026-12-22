export type Parsed<T> =
  | { readonly kind: 'valid'; readonly input: T }
  | { readonly kind: 'invalid'; readonly issue: string };

type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type ByDay = Weekday | { readonly day: Weekday; readonly nth?: number };

// Both ends included. An until before from runs past midnight.
export interface Hours {
  readonly from: string;
  readonly until: string;
}

type Frequency = 'minutely' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';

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

export type Schedule = RepeatSchedule;

// A one-shot at an instant with its offset, or a repeating schedule.
export type Timing = { readonly at: string } | { readonly schedule: Schedule };

export interface NormalizedSchedule {
  readonly repeat: Repeat;
  readonly hours: Hours | null;
  readonly zone: string;
  readonly catchUp: CatchUp;
}

// How far a repeat has come: the time its next slot lies after, and the key of the newest slot it
// fired, skipped or passed over, or null before the first.
export interface HandledSlots {
  readonly afterMs: number;
  readonly handledKey: string | null;
}

export interface NextFire {
  readonly scheduledFor: number;

  readonly dedupeKey: string;
}
