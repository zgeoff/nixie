// When the API said it takes another request, from the headers of an error response: a count of
// milliseconds, a count of seconds or an HTTP date. null when it said nothing that can be read.
export function pickRetryAtMs(headers: Headers, nowMs: number): number | null {
  const waitMs = toCount(headers.get('retry-after-ms'));

  if (waitMs !== null) {
    return nowMs + Math.ceil(waitMs);
  }

  const after = headers.get('retry-after');
  const waitSeconds = toCount(after);

  if (waitSeconds !== null) {
    return nowMs + Math.ceil(waitSeconds * 1000);
  }

  const atMs = Date.parse(after ?? '');

  return Number.isNaN(atMs) || atMs <= nowMs ? null : atMs;
}

const COUNT_PATTERN = /^\d{1,9}(?:\.\d{1,9})?$/u;

function toCount(value: string | null): number | null {
  const text = value?.trim() ?? '';

  return COUNT_PATTERN.test(text) ? Number(text) : null;
}
