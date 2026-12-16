import { expect, mock, test } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import type { Logger } from '@heynixie/logger';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { createSpendInputs } from './create-spend-inputs';

test('it reads the exchange rate for the display through the fetch it is given', async () => {
  const credentials = await createTestCredentials({ settings: { spend_token: 'gateway-token' } });

  const recording = buildRecordingFetch(() =>
    Response.json({ date: '2026-12-01', rates: { EUR: 0.9 } }),
  );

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
    },
  );

  const rate = await inputs?.display?.readRate();

  expect({ rate, requests: recording.requests }).toStrictEqual({
    rate: 0.9,
    requests: [{ method: 'GET', url: 'https://rates.example/v1/latest?base=USD&symbols=EUR' }],
  });
});
