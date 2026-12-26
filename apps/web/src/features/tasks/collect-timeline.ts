import type { TaskTurn, ThreadEntry } from './types.ts';

type Entry =
  | ThreadEntry
  | {
      readonly who: 'to-conversation';
      readonly messageID: string;
      readonly atMs: number;
      readonly text: string;
    };

export type TimelineItem =
  | { readonly kind: 'message'; readonly atMs: number; readonly entry: Entry }
  | { readonly kind: 'turn'; readonly atMs: number; readonly turn: TaskTurn };

// A task's thread as its page shows it, oldest first. A turn that ended stands after what it said, and
// one that still runs is last. A turn from before the first message shown stays out.
export function collectTimeline(
  entries: readonly Entry[],
  turns: readonly TaskTurn[],
): readonly TimelineItem[] {
  const startMs = Math.min(...entries.map((entry) => entry.atMs));

  const items: readonly TimelineItem[] = [
    ...entries.map((entry) => ({ kind: 'message' as const, atMs: entry.atMs, entry })),
    ...turns
      .filter((turn) => (turn.endedAtMs ?? Number.POSITIVE_INFINITY) >= startMs)
      .map((turn) => ({
        kind: 'turn' as const,
        atMs: turn.endedAtMs ?? Number.POSITIVE_INFINITY,
        turn,
      })),
  ];

  // The sort is stable, so a message at the same moment as the end of a turn stays before it.
  return items.toSorted((left, right) => (left.atMs === right.atMs ? 0 : left.atMs - right.atMs));
}
