import { expect, test } from 'bun:test';
import { serveScriptedModelAPI } from './serve-scripted-model-api';

test('it answers a POST to the test host with the next scripted answer and records it', async () => {
  const api = serveScriptedModelAPI([
    { kind: 'error', status: 429, body: { error: { type: 'rate_limit_error' } } },
  ]);

  const response = await fetch('https://loop-model.test/v1/messages', {
    method: 'POST',
    body: '{"model":"claude-sonnet-5-5"}',
  });

  expect([response.status, api.requests.map((request) => request.body)]).toStrictEqual([
    429,
    ['{"model":"claude-sonnet-5-5"}'],
  ]);
});
