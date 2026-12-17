export interface EndedPass {
  readonly everyMs: number;
  readonly backOffMs: number;

  // When the pass started, and the time now.
  readonly atMs: number;
  readonly nowMs: number;
  readonly nextAtMs: number | null;

  // Whether the pass committed an event through its own write.
  readonly hasAppended: boolean;
}

// How long a loop sleeps after a pass that succeeded, unless a commit wakes it. Work that was due
// when the pass started and still is, after a pass that appended nothing, waits the back-off, so
// work that can't go on never spins the loop.
export function pickSleepMs(pass: EndedPass): number {
  if (pass.nextAtMs === null) {
    return pass.everyMs;
  }

  if (pass.nextAtMs <= pass.atMs && !pass.hasAppended) {
    return Math.min(pass.backOffMs, pass.everyMs);
  }

  return Math.min(Math.max(pass.nextAtMs - pass.nowMs, 0), pass.everyMs);
}
