import { PERIODS } from '../constants.ts';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import type { Limits, Period } from '../types.ts';

export interface RoomFacts {
  readonly today: string;
  readonly limits: Limits;

  // What was charged in the period of each kind that today falls in.
  readonly used: Readonly<Record<Period, number>>;
}

export type PickedRoom =
  | { readonly kind: 'room' }
  | { readonly kind: 'no-room'; readonly period: Period; readonly resetsOn: string };

// Whether the whole amount fits in every period. The refusal names the shortest one that is full.
export function pickRoom(facts: RoomFacts, micros: number): PickedRoom {
  const period = PERIODS.find((candidate) => {
    const limit = facts.limits[candidate];

    return limit !== null && facts.used[candidate] + micros > limit;
  });

  return period === undefined
    ? { kind: 'room' }
    : { kind: 'no-room', period, resetsOn: getPeriodBounds(facts.today, period).next };
}
