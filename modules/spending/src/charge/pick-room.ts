import { PERIODS } from '../constants.ts';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import type { Limits, Period, Room } from '../types.ts';

export interface RoomFacts {
  readonly today: string;
  readonly limits: Limits;

  // What was charged in the period of each kind that today falls in.
  readonly used: Readonly<Record<Period, number>>;
}

// Whether the whole amount fits in every period, exactly or with some to spare. The refusal names the
// full period that ends last, because the tool works again only then, or one whose limit the amount
// alone is over, because no new period helps with that.
export function pickRoom(facts: RoomFacts, micros: number): Room {
  const full = PERIODS.flatMap((period) => {
    const limit = facts.limits[period];

    if (limit === null || facts.used[period] + micros <= limit) {
      return [];
    }

    const resetsOn = micros > limit ? null : getPeriodBounds(facts.today, period).next;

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
