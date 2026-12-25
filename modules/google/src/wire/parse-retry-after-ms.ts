// How long Google asks to wait, from its Retry-After header in seconds or as a date, or null when it
// names no time.
export function parseRetryAfterMs(header: string | null, nowMs: number): number | null {
  if (header === null) {
    return null;
  }

  const text = header.trim();

  if (/^\d+$/u.test(text)) {
    return Number(text) * 1000;
  }

  const atMs = Date.parse(text);

  return Number.isNaN(atMs) ? null : Math.max(0, atMs - nowMs);
}
