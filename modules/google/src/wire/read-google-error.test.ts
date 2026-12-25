import { expect, test } from 'bun:test';
import { readGoogleError } from './read-google-error.ts';

test.each([
  ['a limit in the errors', 403, '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}'],
  ['a limit of one user', 403, '{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}'],
  ['a limit in the details', 403, '{"error":{"details":[{"reason":"RATE_LIMIT_EXCEEDED"}]}}'],
  ['a limit in the status', 403, '{"error":{"status":"RESOURCE_EXHAUSTED"}}'],
  ['a daily limit', 403, '{"error":{"errors":[{"reason":"dailyLimitExceeded"}]}}'],
  ['a quota', 403, '{"error":{"errors":[{"reason":"quotaExceeded"}]}}'],
  ['a 429 with no body', 429, ''],
])('it reads %s as a rate limit', (_title, status, text) => {
  const error = readGoogleError(status, text);

  expect(error).toStrictEqual({ kind: 'rate-limited' });
});

test.each([
  [
    'a message that quotes a limit',
    403,
    '{"error":{"message":"rateLimitExceeded","errors":[{"reason":"insufficientPermissions"}]}}',
    ['insufficientPermissions'],
  ],
  ['plain text that names a limit', 403, 'rateLimitExceeded', []],
  [
    'a limit under another status',
    400,
    '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}',
    ['rateLimitExceeded'],
  ],
  [
    'a disabled service',
    403,
    '{"error":{"status":"PERMISSION_DENIED","details":[{"reason":"SERVICE_DISABLED"}]}}',
    ['SERVICE_DISABLED', 'PERMISSION_DENIED'],
  ],
  ['a missing item', 404, '{"error":{"errors":[{"reason":"notFound"}]}}', ['notFound']],
])('it reads %s as a refusal', (_title, status, text, reasons) => {
  const error = readGoogleError(status, text);

  expect(error).toStrictEqual({ kind: 'refused', status, reasons });
});

test.each([
  [401, { kind: 'unauthorised' as const }],
  [503, { kind: 'server-error' as const, status: 503 }],
])('it tells a %d apart whatever its body says', (status, expected) => {
  const error = readGoogleError(status, '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}');

  expect(error).toStrictEqual(expected);
});
