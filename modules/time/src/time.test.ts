import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { time } from './time.ts';

async function setupTest(zone: () => string) {
  const testHost = await startTestHost({
    features: [time({ zone })],
    startMs: Date.UTC(2026, 5, 11, 10),
  });

  return { clock: testHost.clock, owner: testHost.capability(['time.now']) };
}

test('it refuses a zone that is not an IANA zone, and says how to set one', () => {
  expect(() => time({ zone: () => 'Mars/Olympus' })).toThrowWithMessage(
    RangeError,
    'set zone to an IANA zone, such as Australia/Sydney: Mars/Olympus',
  );
});

test('it answers time.now with the time on the clock, in UTC and in the zone', async () => {
  const ctx = await setupTest(() => 'Europe/London');

  ctx.clock.advance(90_000);

  const result = await ctx.owner.act('time.now', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      utc: '2026-06-11T10:01:30.000Z',
      local: '2026-06-11T11:01:30+01:00',
      weekday: 'Thursday',
      timeZone: 'Europe/London',
      nowMs: Date.UTC(2026, 5, 11, 10, 1, 30),
    },
  });
});

test('it reads the zone again on each call', async () => {
  let zone = 'UTC';

  const ctx = await setupTest(() => zone);

  zone = 'Australia/Sydney';

  const result = await ctx.owner.act('time.now', {});

  expect(result).toMatchObject({
    kind: 'done',
    value: { local: '2026-06-11T20:00:00+10:00', timeZone: 'Australia/Sydney' },
  });
});

test('it refuses an input with a field, since time.now takes none', async () => {
  const ctx = await setupTest(() => 'UTC');
  const result = await ctx.owner.actUnchecked('time.now', { zone: 'UTC' });

  expect(result).toMatchObject({
    kind: 'invalid',
  });
});

test('it offers time_now with its description and a closed empty input, and names no source', async () => {
  const ctx = await setupTest(() => 'UTC');

  const [listing] = ctx.owner.list();

  const result = await ctx.owner.act('time.now', {});

  expect({ listing, result }).toMatchObject({
    listing: {
      operation: 'time.now',
      toolName: 'time_now',
      description:
        'Returns the current time as utc, in ISO 8601, and as local, in ISO 8601 with its UTC offset, with the local weekday, timeZone, the IANA zone, and nowMs, the same moment in milliseconds since 1970-01-01T00:00Z. Call it whenever an answer depends on the date or the time, such as today, tomorrow, or how long until a time, and before you set a reminder. local uses the configured zone, which may not be where the owner is.',
      input: { type: 'object', additionalProperties: false, properties: {} },
    },
    result: { kind: 'done', sources: [] },
  });
});

test('it refuses time.now and names the zone when the zone setting stops being an IANA zone', async () => {
  let zone = 'UTC';

  const ctx = await setupTest(() => zone);

  zone = 'Mars/Olympus';

  const result = await ctx.owner.act('time.now', {});

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { code: 'unknown-zone', zone: 'Mars/Olympus' },
    sentence:
      'The time zone setting is Mars/Olympus, which is not an IANA zone, such as Australia/Sydney.',
  });
});
