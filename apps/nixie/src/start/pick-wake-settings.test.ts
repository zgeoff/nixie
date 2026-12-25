import { expect, test } from 'bun:test';
import { pickWakeSettings } from './pick-wake-settings.ts';

test('it leaves out both times with no setting', () => {
  expect(pickWakeSettings({ NIXIE_OWNER_ZONE: 'UTC' })).toStrictEqual({
    kind: 'picked',
    wakes: {},
  });
});

test('it takes both times, down to 1 minute and up to 3650 days', () => {
  const picked = pickWakeSettings({
    NIXIE_OWNER_ZONE: 'UTC',
    NIXIE_WAKE_RULES_WINDOW: 60_000,
    NIXIE_WAKE_RULES_REPLY_EXPIRY: 315_360_000_000,
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    wakes: { windowMs: 60_000, replyExpiryMs: 315_360_000_000 },
  });
});

test.each([
  [
    'a window under a minute',
    { NIXIE_WAKE_RULES_WINDOW: 59_999 },
    'NIXIE_WAKE_RULES_WINDOW must be a duration from 1m to 3650d',
  ],
  [
    'an expiry over 3650 days',
    { NIXIE_WAKE_RULES_REPLY_EXPIRY: 315_360_000_001 },
    'NIXIE_WAKE_RULES_REPLY_EXPIRY must be a duration from 1m to 3650d',
  ],
  [
    'an expiry under the usual window of 15 minutes',
    { NIXIE_WAKE_RULES_REPLY_EXPIRY: 899_999 },
    'NIXIE_WAKE_RULES_WINDOW must be at most NIXIE_WAKE_RULES_REPLY_EXPIRY',
  ],
  [
    'a window past the expiry',
    { NIXIE_WAKE_RULES_WINDOW: 120_000, NIXIE_WAKE_RULES_REPLY_EXPIRY: 60_000 },
    'NIXIE_WAKE_RULES_WINDOW must be at most NIXIE_WAKE_RULES_REPLY_EXPIRY',
  ],
])('it refuses %s', (_name, settings, issue) => {
  const picked = pickWakeSettings({ NIXIE_OWNER_ZONE: 'UTC', ...settings });

  expect(picked).toStrictEqual({ kind: 'invalid', issue });
});
