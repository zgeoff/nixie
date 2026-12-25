// How long a Retry-After header asks to be left alone, as seconds or as a date, or null for none.
export function parseRetryAfterMs(headers: Headers, nowMs: number): number | null {
  const value = headers.get('retry-after')?.trim();

  if (value === undefined || value === '') {
    return null;
  }

  if (/^\d{1,9}$/u.test(value)) {
    return Number(value) * 1000;
  }

  const dateMs = Date.parse(value);

  return Number.isNaN(dateMs) ? null : Math.max(0, dateMs - nowMs);
}
