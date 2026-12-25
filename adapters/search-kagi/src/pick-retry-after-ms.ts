// How long the answer asks to be left alone, or null when it names no time. A date counts from the date
// of the answer itself, so a clock that is wrong here changes nothing.
export function pickRetryAfterMs(headers: Headers): number | null {
  const after = headers.get('retry-after')?.trim() ?? '';

  if (/^\d+$/u.test(after)) {
    return Number(after) * 1000;
  }

  const waitMs = Date.parse(after) - Date.parse(headers.get('date') ?? '');

  return Number.isNaN(waitMs) ? null : Math.max(0, waitMs);
}
