import { expect, test } from 'bun:test';
import { pickMailSettings } from './pick-mail-settings.ts';

test('it picks how often nixie asks for mail, and where the service names its addresses', () => {
  const picked = pickMailSettings({
    NIXIE_MAIL_HOST_POLL_INTERVAL: 5000,
    NIXIE_MAIL_SESSION_URL: 'https://api.fastmail.com/jmap/other',
  });

  expect(picked).toStrictEqual({
    hostPollIntervalMs: 5000,
    sessionURL: 'https://api.fastmail.com/jmap/other',
  });
});

test('it picks nothing for a deployment that sets none', () => {
  expect(pickMailSettings({})).toStrictEqual({});
});
