import { expect, test } from 'bun:test';
import { pickMandateEnd } from './pick-mandate-end.ts';

test('#pickMandateEnd ends a mandate with no expiry at the next midnight in the zone', () => {
  const end = pickMandateEnd({
    untilMs: undefined,
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'Australia/Sydney',
  });

  expect(end).toStrictEqual({ kind: 'ends', expiresAtMs: Date.parse('2031-03-03T13:00:00Z') });
});

test('#pickMandateEnd ends a mandate at the time it gives', () => {
  const end = pickMandateEnd({
    untilMs: Date.parse('2031-03-03T18:00:00+00:00'),
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'UTC',
  });

  expect(end).toStrictEqual({ kind: 'ends', expiresAtMs: Date.parse('2031-03-03T18:00:00Z') });
});

test('#pickMandateEnd refuses a mandate with no expiry while the zone is unknown', () => {
  const end = pickMandateEnd({
    untilMs: undefined,
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: null,
  });

  expect(end).toStrictEqual({
    kind: 'refused',
    refusal: { code: 'zone_unknown', message: expect.stringContaining('with until') },
  });
});

test('#pickMandateEnd ends a mandate at the time it gives while the zone is unknown', () => {
  const end = pickMandateEnd({
    untilMs: Date.parse('2031-03-03T18:00:00+00:00'),
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: null,
  });

  expect(end).toStrictEqual({ kind: 'ends', expiresAtMs: Date.parse('2031-03-03T18:00:00Z') });
});

test('#pickMandateEnd refuses an expiry in the past, with the time now in the zone', () => {
  const end = pickMandateEnd({
    untilMs: Date.parse('2000-01-01T00:00:00Z'),
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'Australia/Sydney',
  });

  expect(end).toStrictEqual({
    kind: 'refused',
    refusal: {
      code: 'expires_past',
      nowMs: Date.parse('2031-03-03T09:00:00Z'),
      message:
        'That end has passed: it is 2031-03-03T20:00:00+11:00 now. Propose the mandate again with a later until, or leave until out for the next midnight.',
    },
  });
});

test('#pickMandateEnd ends a mandate at a time far past the next midnight', () => {
  const end = pickMandateEnd({
    untilMs: Date.parse('2100-01-01T00:00:00Z'),
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'Australia/Sydney',
  });

  expect(end).toStrictEqual({ kind: 'ends', expiresAtMs: Date.parse('2100-01-01T00:00:00Z') });
});
