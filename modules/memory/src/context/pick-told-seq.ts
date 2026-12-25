import { SHOWN_NEWS_PREFIX } from '../constants.ts';

// How far in the log the thread was told of changes, by the newest shown item that says so, or null when
// none does.
export function pickToldSeq(givenItems: readonly string[]): number | null {
  const shown = givenItems.findLast((shownItem) => shownItem.startsWith(SHOWN_NEWS_PREFIX));

  return shown === undefined ? null : Number(shown.slice(SHOWN_NEWS_PREFIX.length));
}
