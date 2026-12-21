import { WAKE_LIMIT_REACHED_TYPE } from '../constants.ts';

export interface Waker {
  readonly message_id: string;
  readonly type: string;
  readonly wakes_in_row: number;
}

// The message whose count of wakes in a row a step answers: the lowest of what woke it. Of two with
// the same count it picks the notice of the wake limit, whose thread then knows of the stretch
// already, and otherwise the earlier one. Null means nothing woke the step.
export function pickLowestWakesInRow(
  current: Waker | null,
  waking: readonly Waker[],
): Waker | null {
  const wakers = current === null ? waking : [current, ...waking];

  return wakers.reduce<Waker | null>(
    (lowest, waker) => (lowest === null || isLower(waker, lowest) ? waker : lowest),
    null,
  );
}

function isLower(waker: Waker, lowest: Waker): boolean {
  if (waker.wakes_in_row !== lowest.wakes_in_row) {
    return waker.wakes_in_row < lowest.wakes_in_row;
  }

  return waker.type === WAKE_LIMIT_REACHED_TYPE && lowest.type !== WAKE_LIMIT_REACHED_TYPE;
}
