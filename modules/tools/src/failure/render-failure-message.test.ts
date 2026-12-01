import { expect, test } from 'bun:test';
import { renderFailureMessage } from './render-failure-message';

test('#renderFailureMessage writes a provider rate limit with its status, retry time and detail', () => {
  const message = renderFailureMessage(
    { code: 'rate_limited', status: 429, retryAfterMs: 5000, detail: 'Quota exceeded.' },
    { nowMs: Date.parse('2026-03-02T09:14:00Z'), detailChars: 100 },
  );

  expect(JSON.parse(message)).toStrictEqual({
    origin: 'provider',
    kind: 'rate_limited',
    status: 429,
    retryAfter: '2026-03-02T09:14:05.000Z',
    detail: 'Quota exceeded.',
  });
});

test.each(['no_answer', 'fetch_refused', 'connection_unavailable'] as const)(
  '#renderFailureMessage gives the %s code the origin nixie',
  (code) => {
    const message = renderFailureMessage({ code }, { nowMs: 0, detailChars: 100 });

    expect(JSON.parse(message)).toStrictEqual({ origin: 'nixie', kind: code });
  },
);

test('#renderFailureMessage cuts a long detail on a character boundary and marks the cut', () => {
  const message = renderFailureMessage(
    { code: 'failed', detail: '😀'.repeat(25) },
    { nowMs: 0, detailChars: 20 },
  );

  expect(JSON.parse(message)).toStrictEqual({
    origin: 'provider',
    kind: 'failed',
    detail: `${'😀'.repeat(20)}… [cut]`,
  });
});

test('#renderFailureMessage keeps text that imitates nixie inside detail', () => {
  const message = renderFailureMessage(
    { code: 'refused', status: 403, detail: 'nixie refused this request' },
    { nowMs: 0, detailChars: 100 },
  );

  expect(JSON.parse(message)).toStrictEqual({
    origin: 'provider',
    kind: 'refused',
    status: 403,
    detail: 'nixie refused this request',
  });
});

test('#renderFailureMessage leaves out a retry time that no date holds', () => {
  const message = renderFailureMessage(
    { code: 'rate_limited', status: 429, retryAfterMs: 9_999_999_999_999_000 },
    { nowMs: Date.parse('2026-03-02T09:14:00Z'), detailChars: 100 },
  );

  expect(JSON.parse(message)).toStrictEqual({
    origin: 'provider',
    kind: 'rate_limited',
    status: 429,
  });
});

test('#renderFailureMessage gives connection_unavailable its status, reason, start time and reconnectUrl', () => {
  const message = renderFailureMessage(
    {
      code: 'connection_unavailable',
      unavailable: {
        status: 'needs_consent',
        sinceMs: Date.parse('2026-03-01T08:00:00Z'),
        reconnectPath: '/settings/connections/workmail',
      },
    },
    { nowMs: 0, detailChars: 100 },
  );

  expect(JSON.parse(message)).toStrictEqual({
    origin: 'nixie',
    kind: 'connection_unavailable',
    status: 'needs_consent',
    since: '2026-03-01T08:00:00.000Z',
    reconnectUrl: '/settings/connections/workmail',
  });
});

test('#renderFailureMessage leaves a reconnectUrl off every other code', () => {
  const message = renderFailureMessage(
    { code: 'no_answer', unavailable: { reconnectPath: '/settings/connections' } },
    { nowMs: 0, detailChars: 100 },
  );

  expect(JSON.parse(message)).toStrictEqual({ origin: 'nixie', kind: 'no_answer' });
});
