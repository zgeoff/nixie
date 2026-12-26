import { expect, test } from 'bun:test';
import { pickMandateEnd } from './pick-mandate-end.ts';

test('#pickMandateEnd ends a mandate with no expiry at the next midnight in the zone', () => {
  const end = pickMandateEnd({
    untilMs: undefined,
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'Australia/Sydney',
    maxHours: 24,
  });

  expect(end).toStrictEqual({ kind: 'ends', expiresAtMs: Date.parse('2031-03-03T13:00:00Z') });
});

test('#pickMandateEnd ends a mandate at the time it gives', () => {
  const end = pickMandateEnd({
    untilMs: Date.parse('2031-03-03T18:00:00+00:00'),
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'UTC',
    maxHours: 24,
  });

  expect(end).toStrictEqual({ kind: 'ends', expiresAtMs: Date.parse('2031-03-03T18:00:00Z') });
});

test('#pickMandateEnd refuses a mandate with no expiry while the zone is unknown', () => {
  const end = pickMandateEnd({
    untilMs: undefined,
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: null,
    maxHours: 24,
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
    maxHours: 24,
  });

  expect(end).toStrictEqual({ kind: 'ends', expiresAtMs: Date.parse('2031-03-03T18:00:00Z') });
});

test('#pickMandateEnd refuses an expiry in the past, with the time now in the zone', () => {
  const end = pickMandateEnd({
    untilMs: Date.parse('2000-01-01T00:00:00Z'),
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'Australia/Sydney',
    maxHours: 24,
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

test('#pickMandateEnd refuses an expiry beyond the longest mandate and names the latest end', () => {
  const end = pickMandateEnd({
    untilMs: Date.parse('2100-01-01T00:00:00Z'),
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'Australia/Sydney',
    maxHours: 24,
  });

  expect(end).toStrictEqual({
    kind: 'refused',
    refusal: {
      code: 'expires_beyond_max',
      maxHours: 24,
      latestAtMs: Date.parse('2031-03-04T09:00:00Z'),
      message:
        'A mandate lasts at most 24 hours. Propose it again with until at or before 2031-03-04T20:00:00+11:00.',
    },
  });
});

test('#pickMandateEnd refuses a next midnight further off than the longest mandate', () => {
  const end = pickMandateEnd({
    untilMs: undefined,
    nowMs: Date.parse('2031-03-03T09:00:00Z'),
    zone: 'UTC',
    maxHours: 6,
  });

  expect(end).toMatchObject({ kind: 'refused', refusal: { code: 'expires_beyond_max' } });
});
