import { expect, test } from 'bun:test';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { buildWalletRates } from './build-wallet-rates';

test.each([
  {
    kind: 'the default source',
    ratesURL: null,
    url: 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD',
  },
  {
    kind: 'the source the deployment names',
    ratesURL: 'https://rates.example/v1',
    url: 'https://rates.example/v1/latest?base=USD&symbols=AUD',
  },
])('it reads a rate from $kind through the fetch it is given', async (row) => {
  const recording = buildRecordingFetch(() =>
    Response.json({ date: '2026-12-01', rates: { AUD: 1.5 } }),
  );

  const rate = await buildWalletRates({ ratesURL: row.ratesURL, fetch: recording.fetch }).readRate(
    'USD',
    'AUD',
  );

  expect({ rate: rate?.rate, requests: recording.requests }).toStrictEqual({
    rate: 1.5,
    requests: [{ method: 'GET', url: row.url }],
  });
});
