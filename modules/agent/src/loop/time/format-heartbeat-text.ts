const units = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
  ['second', 1000],
  ['millisecond', 1],
] as const;

// The words of a heartbeat. They say what the turn is for, because the system prompt doesn't.
export function formatHeartbeatText(afterMs: number): string {
  const parts: string[] = [];
  let remainingMs = afterMs;

  for (const [unit, sizeMs] of units) {
    const count = Math.floor(remainingMs / sizeMs);

    if (count > 0) {
      parts.push(`${String(count)} ${unit}${count === 1 ? '' : 's'}`);

      remainingMs %= sizeMs;
    }
  }

  const duration = new Intl.ListFormat('en').format(parts);

  const singular = units.some(([, sizeMs]) => afterMs === sizeMs);
  const passed = `${duration} ${singular ? 'has' : 'have'} passed.`;

  return `${passed} This turn is your own. You can use it however you like, including ending it silently.`;
}
