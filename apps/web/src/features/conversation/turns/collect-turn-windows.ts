import type { TurnWindow } from './types.ts';

// The stretch of time that each page of messages covers, oldest first. pageStarts: when the first
// message of each page was sent, oldest first. The newest window has no end, and the oldest no start
// once no earlier page is left.
export function collectTurnWindows(
  pageStarts: readonly number[],
  hasEarlier: boolean,
): readonly TurnWindow[] {
  if (pageStarts.length === 0) {
    return [{}];
  }

  return pageStarts.map((sinceMs, index) => {
    const untilMs = pageStarts[index + 1];

    return {
      ...(index === 0 && !hasEarlier ? {} : { sinceMs }),
      ...(untilMs === undefined ? {} : { untilMs }),
    };
  });
}
