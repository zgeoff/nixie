const DAY_MS = 86_400_000;

export interface LastDayFacts {
  // When the user is first told that the key ends soon.
  readonly warnsAtMs: number;

  // Whether the last day is over.
  readonly isPast: boolean;
}

// How near the last day of a key is, given as YYYY-MM-DD in UTC, which the key works through.
export function pickLastDay(lastDay: string, warnDays: number, nowMs: number): LastDayFacts {
  const startMs = Date.parse(`${lastDay}T00:00:00Z`);

  return { warnsAtMs: startMs - warnDays * DAY_MS, isPast: nowMs >= startMs + DAY_MS };
}
