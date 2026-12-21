export interface TakenCount {
  readonly wakes: 0 | 1;
  readonly wakes_in_row: number;
}

// The count of wakes in a row a step answers: the lowest of what woke it so far. A message that
// didn't wake the thread leaves the count as it was, and null means nothing has woken the step yet.
export function pickLowestWakesInRow(
  current: number | null,
  taken: readonly TakenCount[],
): number | null {
  const waking = taken.filter((row) => row.wakes === 1).map((row) => row.wakes_in_row);
  const counts = current === null ? waking : [current, ...waking];

  return counts.length === 0 ? null : Math.min(...counts);
}
