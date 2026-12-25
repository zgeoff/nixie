export interface WindowFacts {
  readonly windowMs: number;

  // When the wait's last news woke its thread, or will, or null when it never did.
  readonly lastWakeAtMs: number | null;

  // When that wake was given. A held wake can fall due as new news comes, so its own time can't tell
  // whether this look gave it.
  readonly lastWakeSetAtMs: number | null;
}

export interface Hearing<W> {
  readonly wait: W;
  readonly wakeAtMs: number;
}

// Each wait with the soonest time its news may wake the thread, soonest first. A thread hears one
// firing once, so the first delivery to it carries the soonest time of any of its waits: one that is
// ready wakes it at once, and one inside its window joins that wake.
export function pickHearings<W extends WindowFacts>(
  waits: readonly W[],
  nowMs: number,
): Hearing<W>[] {
  return waits
    .map((wait) => ({ wait, wakeAtMs: pickWakeAtMs(wait, nowMs) }))
    .toSorted((first, second) => first.wakeAtMs - second.wakeAtMs);
}

function pickWakeAtMs(wait: WindowFacts, nowMs: number): number {
  const lastMs = wait.lastWakeAtMs;

  if (lastMs === null) {
    return nowMs;
  }

  // A source fires all the news of one look in one commit, and the thread reads it together. So the
  // wake that this look gave takes the rest of its news, and no second window starts.
  if (wait.lastWakeSetAtMs === nowMs) {
    return lastMs;
  }

  // A wake still to come takes this news too.
  return lastMs > nowMs ? lastMs : Math.max(nowMs, lastMs + wait.windowMs);
}
