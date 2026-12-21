export interface Waker {
  readonly message_id: string;
  readonly type: string;
  readonly wakes_in_row: number;
}

// The message whose count of wakes in a row a step answers: the lowest of what woke it, and the
// earlier one of two with the same count. Null means nothing woke the step.
export function pickLowestWakesInRow(
  current: Waker | null,
  waking: readonly Waker[],
): Waker | null {
  const wakers = current === null ? waking : [current, ...waking];

  return wakers.reduce<Waker | null>(
    (lowest, waker) =>
      lowest === null || waker.wakes_in_row < lowest.wakes_in_row ? waker : lowest,
    null,
  );
}
