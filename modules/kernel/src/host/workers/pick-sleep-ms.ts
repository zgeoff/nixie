interface EndedWork {
  readonly everyMs: number;
  readonly backOffMs: number;

  // When the round started, and the time now.
  readonly atMs: number;
  readonly nowMs: number;
  readonly nextAtMs: number | null;

  // Whether the round committed an event through its own write.
  readonly hasAppended: boolean;
}

// How long a loop sleeps after work that succeeded, unless a commit wakes it. Work that was due
// when it started and still is, after work that appended nothing, waits the back-off, so
// work that can't go on never spins the loop.
export function pickSleepMs(work: EndedWork): number {
  if (work.nextAtMs === null) {
    return work.everyMs;
  }

  if (work.nextAtMs <= work.atMs && !work.hasAppended) {
    return Math.min(work.backOffMs, work.everyMs);
  }

  return Math.min(Math.max(work.nextAtMs - work.nowMs, 0), work.everyMs);
}
