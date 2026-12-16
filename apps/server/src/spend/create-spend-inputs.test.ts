import { expect, mock, test } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import type { Logger } from '@heynixie/logger';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { createSpendInputs } from './create-spend-inputs';

test('it reads the exchange rate for the display through the fetch it is given', async () => {
  const credentials = await createTestCredentials({ settings: { spend_token: 'gateway-token' } });

  const recording = buildRecordingFetch(() =>
    Response.json({ date: '2026-12-01', rates: { EUR: 0.9 } }),
  );

  const clock = createFakeClock({ startMs: 0 });

  const inputs = createSpendInputs(
    {
      control: 'http://127.0.0.1:9100',
      token: 'deployment:spend_token',
      modelURL: 'http://127.0.0.1:9101',
    },
    credentials,
    {
      config: { currency: 'EUR', rates_url: 'https://rates.example/v1' },
      log: mock<Logger>(),
      fetch: recording.fetch,
      clock,
    },
  );

  const rate = await inputs?.display?.readRate();

  expect({ rate, requests: recording.requests }).toStrictEqual({
    rate: 0.9,
    requests: [{ method: 'GET', url: 'https://rates.example/v1/latest?base=USD&symbols=EUR' }],
  });
});

test('it refreshes the exchange rate once the clock it is given moves a day on', async () => {
  const credentials = await createTestCredentials({ settings: { spend_token: 'gateway-token' } });

  const recording = buildRecordingFetch(() =>
    Response.json({ date: '2026-12-01', rates: { EUR: 0.9 } }),
  );

  const clock = createFakeClock({ startMs: 0 });

  const inputs = createSpendInputs(
    {
      control: 'http://127.0.0.1:9100',
      token: 'deployment:spend_token',
      modelURL: 'http://127.0.0.1:9101',
    },
    credentials,
    {
      config: { currency: 'EUR', rates_url: 'https://rates.example/v1' },
      log: mock<Logger>(),
      fetch: recording.fetch,
      clock,
    },
  );

  await inputs?.display?.readRate();

  clock.advance(24 * 60 * 60 * 1000);

  await inputs?.display?.readRate();

  // the refresh runs behind the second read, so a third read waits for it
  await inputs?.display?.readRate();

  expect(recording.requests).toStrictEqual([
    { method: 'GET', url: 'https://rates.example/v1/latest?base=USD&symbols=EUR' },
    { method: 'GET', url: 'https://rates.example/v1/latest?base=USD&symbols=EUR' },
  ]);
});
