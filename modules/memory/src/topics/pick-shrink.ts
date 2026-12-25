import { FOLDED_GISTS } from '../constants.ts';
import type { TopicRow } from './collect-topic-rows.ts';

export interface RowState {
  readonly row: TopicRow;
  readonly isFolded: boolean;
  readonly isDropped: boolean;

  // the sub-topics that show their count and their newest gists alone, by name
  readonly foldedSubs: readonly string[];
}

interface Shrink {
  readonly index: number;
  readonly state: RowState;
}

// The next change that makes the index smaller, or null when nothing is left to cut. It folds the
// open sub-topic with the most items, in any topic, until every sub-topic is folded. Only then does
// it fold a whole topic, the one with the most items. Then it drops the topic with the fewest items.
export function pickShrink(states: readonly RowState[]): Shrink | null {
  const live = states.flatMap((state, index) => (state.isDropped ? [] : [{ index, state }]));
  const open = live.filter((entry) => !entry.state.isFolded);
  const subFolds = open.flatMap((entry) => collectSubFolds(entry));

  const wholeFolds = open
    .filter((entry) => entry.state.row.gists.length > FOLDED_GISTS)
    .map((entry) => ({
      index: entry.index,
      state: { ...entry.state, isFolded: true },
      size: entry.state.row.gists.length,
    }));

  const smallest = pickLast(
    live,
    (left, right) => left.state.row.gists.length <= right.state.row.gists.length,
  );

  return (
    pickLast(subFolds, isBigger) ??
    pickLast(wholeFolds, isBigger) ??
    (smallest === null
      ? null
      : { index: smallest.index, state: { ...smallest.state, isDropped: true } })
  );
}

interface SizedShrink extends Shrink {
  readonly size: number;
}

function collectSubFolds(entry: Shrink): readonly SizedShrink[] {
  const state = entry.state;

  return state.row.subTopics
    .filter((sub) => !state.foldedSubs.includes(sub.name))
    .map((sub) => ({
      index: entry.index,
      state: { ...state, foldedSubs: [...state.foldedSubs, sub.name] },
      size: sub.gists.length,
    }));
}

// The last entry that no other entry beats, so a tie goes to the later one.
function pickLast<T>(entries: readonly T[], isBetter: (left: T, right: T) => boolean): T | null {
  let best: T | null = null;

  for (const entry of entries) {
    if (best === null || isBetter(entry, best)) {
      best = entry;
    }
  }

  return best;
}

function isBigger(left: SizedShrink, right: SizedShrink): boolean {
  return left.size >= right.size;
}
