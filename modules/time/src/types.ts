import type { Feature, Operation } from '@heynixie/core';

export interface TimeOptions {
  // The IANA zone that local time uses, such as Australia/Sydney.
  readonly ownerZone: string;
}

export type TimeNowInput = Readonly<Record<string, never>>;

export interface TimeNowOutput {
  readonly utc: string;
  readonly local: string;
  readonly weekday: string;
  readonly timeZone: string;
  readonly nowMs: number;
}

export interface TimeOperations {
  readonly 'time.now': Operation<TimeNowInput, TimeNowOutput>;
}

export type Time = Feature<TimeOperations>;
