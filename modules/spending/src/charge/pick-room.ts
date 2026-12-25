import { PERIODS } from '../constants.ts';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import type { Limits, Period, Room } from '../types.ts';

export interface RoomFacts {
  readonly today: string;
  readonly limits: Limits;

  // What was charged in the period of each kind that today falls in.
  readonly used: Readonly<Record<Period, number>>;

  // The last date that a charge nixie can't read may carry, or null when it reads them all.
  readonly lostThrough: string | null;
}

// Whether the whole amount fits in every period. The refusal names the full period that ends last, or
// one whose limit the amount alone is over, because no new period helps with that. A period that may
// hold a charge nixie can't read counts as full.
export function pickRoom(facts: RoomFacts, micros: number): Room {
  const full = PERIODS.flatMap((period) => {
    const limit = facts.limits[period];
    const lost = facts.lostThrough;
    const isCounted = lost === null || lost < getPeriodBounds(facts.today, period).from;

    if (limit === null || (isCounted && facts.used[period] + micros <= limit)) {
      return [];
    }

    const fullDate = isCounted ? facts.today : lost;
    const resetsOn = micros > limit ? null : getPeriodBounds(fullDate, period).next;

    return [{ kind: 'no-room' as const, period, resetsOn }];
  });

  return (
    full.find((refusal) => refusal.resetsOn === null) ??
    full.toSorted((left, right) => compareDates(left.resetsOn, right.resetsOn)).at(-1) ?? {
      kind: 'room',
    }
  );
}

function compareDates(left: string | null, right: string | null): number {
  return (left ?? '').localeCompare(right ?? '');
}
