import type { Waker } from './pick-lowest-wakes-in-row.ts';

interface InboxWaker extends Waker {
  readonly wake_chain: 'peer' | 'reset' | null;
  readonly from_kind: string;
}

// Start a new chain when a reset arrived in this batch. Otherwise continue from the highest
// peer count. Results and retries carry no count of their own.
export function pickInboxWaker(
  current: InboxWaker | null,
  waking: readonly InboxWaker[],
): InboxWaker | null {
  const reset = waking.find((row) => row.wake_chain === 'reset' || row.from_kind === 'user');

  return (
    reset ??
    waking.reduce<InboxWaker | null>(
      (highest, row) =>
        row.wake_chain === 'peer' && (highest === null || row.wakes_in_row > highest.wakes_in_row)
          ? row
          : highest,
      current,
    )
  );
}
