import type { Message } from './types.ts';

// Where the next page of forgotten messages starts, walking back from the newest, or null once a
// page was short or reached back past the oldest message the view shows.
export function pickNextForgottenPage(
  page: readonly Message[],
  limit: number,
  oldestShownAtMs: number,
): string | null {
  const [first] = page;

  if (first === undefined || page.length < limit || first.atMs < oldestShownAtMs) {
    return null;
  }

  return first.messageID;
}
