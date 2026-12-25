import type { NoticeLevel } from '../types.ts';

export interface HoldFacts {
  readonly nowMs: number;
  readonly isCallLive: boolean;

  // When a page was last on screen, or null when none was.
  readonly shownAtMs: number | null;
  readonly presenceMs: number;

  // When the quiet hours that hold now end, or null outside them.
  readonly quietEndMs: number | null;
}

interface HeldPush {
  readonly level: NoticeLevel;
  readonly isUrgent: boolean;

  // Whether your browsers were told a count, which a silent push only replaces.
  readonly isCountTold: boolean;
}

const CALL_LOOKS_EVERY_MS = 30_000;

// When to look again at a push that must not go out now, or null when it may go.
export function pickHoldUntilMs(facts: HoldFacts, push: HeldPush): number | null {
  if (facts.isCallLive) {
    return facts.nowMs + CALL_LOOKS_EVERY_MS;
  }

  const isNoticed = push.level === 'alert' || !push.isCountTold;
  const awayAtMs = facts.shownAtMs === null ? null : facts.shownAtMs + facts.presenceMs;

  if (isNoticed && awayAtMs !== null && facts.nowMs < awayAtMs) {
    return awayAtMs;
  }

  return push.level === 'alert' && !push.isUrgent ? facts.quietEndMs : null;
}
