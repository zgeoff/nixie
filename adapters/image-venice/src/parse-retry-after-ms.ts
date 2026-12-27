const MOST_MS = 24 * 60 * 60 * 1000;

// How long the provider asks to wait, from its Retry-After header: seconds, or a date, which is read
// against the reply's own date, because the clocks may differ. null when it names no time.
export function parseRetryAfterMs(headers: Headers): number | null {
  const asked = headers.get('retry-after')?.trim() ?? '';

  if (/^\d+$/u.test(asked)) {
    return Math.min(Number(asked) * 1000, MOST_MS);
  }

  const untilMs = Date.parse(asked);
  const answeredMs = Date.parse(headers.get('date') ?? '');

  return Number.isNaN(untilMs) || Number.isNaN(answeredMs)
    ? null
    : Math.min(Math.max(untilMs - answeredMs, 0), MOST_MS);
}
