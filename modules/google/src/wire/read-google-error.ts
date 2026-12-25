import { z } from 'zod';

// What Google says when an account or a project used up its share, with a 403 or a 429.
const LIMIT_REASONS: ReadonlySet<string> = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'dailyLimitExceeded',
  'quotaExceeded',
  'RATE_LIMIT_EXCEEDED',
  'RESOURCE_EXHAUSTED',
]);

export type GoogleError =
  | { readonly kind: 'rate-limited' }

  // reasons holds Google's own codes, such as notFound, the first one first.
  | { readonly kind: 'refused'; readonly status: number; readonly reasons: readonly string[] }
  | { readonly kind: 'server-error'; readonly status: number }
  | { readonly kind: 'unauthorised' };

// What an error answer of Google's says. Only the structured codes count, so a message that quotes one
// never turns a refusal into a limit.
export function readGoogleError(status: number, text: string): GoogleError {
  if (status >= 500) {
    return { kind: 'server-error', status };
  }

  if (status === 401) {
    return { kind: 'unauthorised' };
  }

  const reasons = parseReasons(text);

  return status === 429 || (status === 403 && reasons.some((reason) => LIMIT_REASONS.has(reason)))
    ? { kind: 'rate-limited' }
    : { kind: 'refused', status, reasons };
}

const reasonSchema = z.object({ reason: z.string().optional() });

const errorBodySchema = z.object({
  error: z.object({
    status: z.string().optional(),
    errors: z.array(reasonSchema).optional(),
    details: z.array(reasonSchema).optional(),
  }),
});

function parseReasons(text: string): readonly string[] {
  const parsed = errorBodySchema.safeParse(parseBody(text));

  if (!parsed.success) {
    return [];
  }

  const error = parsed.data.error;

  return [
    ...[...(error.errors ?? []), ...(error.details ?? [])].flatMap((entry) => entry.reason ?? []),
    ...(error.status === undefined ? [] : [error.status]),
  ];
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
