const DESKTOP_LANE = 'desktop';

// Everything that goes to the desktop goes through one lane, so one act runs at a time, and nothing
// repeats one. The caller waits past the limit, so it hears that no answer came.
export function buildDeskSend(timeLimitMs: number, waitMs: number) {
  return {
    retry: { kind: 'never' },
    whenUnknown: 'fail',
    timeLimitMs,
    waitMs,
    lane: () => ({ name: DESKTOP_LANE, atOnce: 1 }),
  } as const;
}
