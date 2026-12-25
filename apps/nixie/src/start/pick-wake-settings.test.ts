import { expect, test } from 'bun:test';
import { pickWakeSettings } from './pick-wake-settings.ts';

test.each([
  [{}, { windowMs: 15 * 60_000, replyExpiryMs: 7 * 86_400_000 }],
  [{ NIXIE_WAKE_RULES_WINDOW: 300_000 }, { windowMs: 300_000, replyExpiryMs: 7 * 86_400_000 }],
  [
    { NIXIE_WAKE_RULES_WINDOW: 86_400_000, NIXIE_WAKE_RULES_REPLY_EXPIRY: 86_400_000 },
    { windowMs: 86_400_000, replyExpiryMs: 86_400_000 },
  ],
])('it reads %j as %j', (settings, wakes) => {
  expect(pickWakeSettings(settings)).toStrictEqual({ kind: 'picked', wakes });
});

test.each([
  { NIXIE_WAKE_RULES_WINDOW: 8 * 86_400_000 },
  { NIXIE_WAKE_RULES_REPLY_EXPIRY: 300_000 },
  { NIXIE_WAKE_RULES_WINDOW: 2 * 86_400_000, NIXIE_WAKE_RULES_REPLY_EXPIRY: 86_400_000 },
])('it refuses a window longer than the time of a reply in %j', (settings) => {
  expect(pickWakeSettings(settings)).toStrictEqual({
    kind: 'invalid',
    issue:
      'NIXIE_WAKE_RULES_WINDOW must be no longer than NIXIE_WAKE_RULES_REPLY_EXPIRY. Left out, they are 15m and 7d',
  });
});
