const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// A gap as v1 wrote it, in at most two units, largest first and rounded down: "40 s", "12 min",
// "3 h 12 min", "2 days 4 h". A clock that stepped back shows as no time.
export function formatGap(gapMs: number): string {
  const lengthMs = Math.max(0, gapMs);

  if (lengthMs < MINUTE_MS) {
    return `${String(Math.floor(lengthMs / SECOND_MS))} s`;
  }

  if (lengthMs < HOUR_MS) {
    return `${String(Math.floor(lengthMs / MINUTE_MS))} min`;
  }

  if (lengthMs < DAY_MS) {
    const hours = `${String(Math.floor(lengthMs / HOUR_MS))} h`;

    return joinUnits(hours, Math.floor((lengthMs % HOUR_MS) / MINUTE_MS), 'min');
  }

  const days = Math.floor(lengthMs / DAY_MS);
  const unit = days === 1 ? 'day' : 'days';

  return joinUnits(`${String(days)} ${unit}`, Math.floor((lengthMs % DAY_MS) / HOUR_MS), 'h');
}

function joinUnits(larger: string, smaller: number, unit: string): string {
  return smaller === 0 ? larger : `${larger} ${String(smaller)} ${unit}`;
}
