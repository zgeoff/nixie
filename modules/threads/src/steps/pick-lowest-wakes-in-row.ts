export interface Waker {
  readonly message_id: string;
  readonly type: string;
  readonly wakes_in_row: number;
}

// A step answers the message with the lowest wake count. When the counts tie, it takes the earlier
// message.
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
