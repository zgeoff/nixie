import { expect, test } from 'bun:test';
import { pickTextsSettings } from './pick-texts-settings.ts';

test('it asks Twilio for texts every 20 seconds when the deployment sets nothing', () => {
  expect(pickTextsSettings({})).toStrictEqual({
    pollIntervalMs: 20_000,
    providerURL: 'https://api.twilio.com',
  });
});

test('it takes the time and the address that the deployment sets', () => {
  const picked = pickTextsSettings({
    NIXIE_TEXTS_POLL_INTERVAL: 60_000,
    NIXIE_TEXTS_PROVIDER_URL: 'https://phone.example',
  });

  expect(picked).toStrictEqual({ pollIntervalMs: 60_000, providerURL: 'https://phone.example' });
});
