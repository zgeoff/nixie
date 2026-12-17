const durationPattern = /^(?<amount>[1-9][0-9]*)(?<unit>ms|s|m|h|d)$/u;

const unitMilliseconds: ReadonlyMap<string, number> = new Map([
  ['ms', 1],
  ['s', 1000],
  ['m', 60_000],
  ['h', 3_600_000],
  ['d', 86_400_000],
]);

// Reads a duration such as 500ms, 5s, 10m, 24h or 7d, as v1's settings did, and returns null for any
// other text or for one that no safe integer of milliseconds holds.
export function parseDuration(text: string): number | null {
  const groups = durationPattern.exec(text)?.groups;
  const amount = groups?.['amount'];
  const unit = groups?.['unit'];

  if (amount === undefined || unit === undefined) {
    return null;
  }

  const durationMs = Number(amount) * (unitMilliseconds.get(unit) ?? 1);

  return Number.isSafeInteger(durationMs) ? durationMs : null;
}
