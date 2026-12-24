import type { PastHold, RestoredCopy, StoreHold } from '@heynixie/kernel';

// The start of a nixie on a restored store.
export interface Restore extends RestoredCopy {
  readonly atMs: number;
}

export interface RestoreFacts {
  readonly holds: readonly StoreHold[];
  readonly pastHolds: readonly PastHold[];

  // When the thread opened, or the turn that a restore may have cut.
  readonly openedAtMs: number;
}

// The newest restore that may have taken something from the thread, whether the user has resumed since
// or not. What opened after a restore missed nothing. The host that restored may have a clock behind
// the copy's, so either time counts.
export function pickRestore(facts: RestoreFacts): Restore | null {
  const restores = [
    ...facts.pastHolds.flatMap((hold) =>
      hold.restored === undefined ? [] : [{ ...hold.restored, atMs: hold.sinceMs }],
    ),
    ...facts.holds.flatMap((hold) =>
      hold.reason.kind === 'restored'
        ? [
            {
              copyID: hold.reason.copyID,
              takenAtMs: hold.reason.takenAtMs,
              atMs: hold.sinceMs,
            },
          ]
        : [],
    ),
  ];

  return (
    restores
      .filter((restore) => Math.max(restore.atMs, restore.takenAtMs) > facts.openedAtMs)
      .toSorted((left, right) => right.atMs - left.atMs)[0] ?? null
  );
}
