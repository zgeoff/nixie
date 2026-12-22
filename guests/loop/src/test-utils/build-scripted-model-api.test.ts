import { expect, test } from 'bun:test';
import { buildScriptedModelAPI } from './build-scripted-model-api';

test('it answers with the scripted events as a stream and records the request', async () => {
  const api = buildScriptedModelAPI([
    { kind: 'stream', events: [{ type: 'message_start' }, { type: 'message_stop' }] },
  ]);

  const response = await api.answerRequest(
    new Request('https://loop-model.test/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': 'stand-in' },
      body: '{"model":"claude-sonnet-4-5"}',
    }),
  );

  const text = await response.text();

  expect({
    contentType: response.headers.get('content-type'),
    text,
    requests: api.requests,
  }).toStrictEqual({
    contentType: 'text/event-stream',
    text: 'event: message_start\ndata: {"type":"message_start"}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n',
    requests: [
      {
        url: 'https://loop-model.test/v1/messages',
        headers: expect.objectContaining({ 'x-api-key': 'stand-in' }),
        body: '{"model":"claude-sonnet-4-5"}',
      },
    ],
  });
});

test.each([
  {
    lineEnd: '\r' as const,
    text: 'event: message_start\rdata: {"type":"message_start"}\r\r',
  },
  {
    lineEnd: '\r\n' as const,
    text: 'event: message_start\r\ndata: {"type":"message_start"}\r\n\r\n',
  },
])('it ends each line of the stream with $lineEnd when the script names it', async (row) => {
  const api = buildScriptedModelAPI([
    { kind: 'stream', events: [{ type: 'message_start' }], lineEnd: row.lineEnd },
  ]);

  const response = await api.answerRequest(
    new Request('https://loop-model.test/v1/messages', { method: 'POST' }),
  );

  const text = await response.text();

  expect(text).toBe(row.text);
});

test('it answers a scripted error with its status and body', async () => {
  const api = buildScriptedModelAPI([
    { kind: 'error', status: 401, body: { error: { type: 'authentication_error' } } },
  ]);

  const response = await api.answerRequest(new Request('https://loop-model.test/v1/messages'));
  const body: unknown = await response.json();

  expect([response.status, body]).toStrictEqual([401, { error: { type: 'authentication_error' } }]);
});

test('it answers a scripted redirect with its status and location', async () => {
  const api = buildScriptedModelAPI([
    { kind: 'redirect', status: 307, location: 'https://elsewhere.test/v1/messages' },
  ]);

  const response = await api.answerRequest(new Request('https://loop-model.test/v1/messages'));

  expect([response.status, response.headers.get('location')]).toStrictEqual([
    307,
    'https://elsewhere.test/v1/messages',
  ]);
});

test('it ends an unended stream after the last data line, with no blank line', async () => {
  const api = buildScriptedModelAPI([
    { kind: 'stream', isUnended: true, events: [{ type: 'message_start' }] },
  ]);

  const response = await api.answerRequest(new Request('https://loop-model.test/v1/messages'));
  const text = await response.text();

  expect(text).toBe('event: message_start\ndata: {"type":"message_start"}\n');
});

test('it ends a held stream with an error when the client aborts', async () => {
  const abort = new AbortController();

  const api = buildScriptedModelAPI([
    { kind: 'stream', events: [{ type: 'message_start' }], isHeldOpen: true },
  ]);

  const response = await api.answerRequest(
    new Request('https://loop-model.test/v1/messages', { method: 'POST', signal: abort.signal }),
  );

  const reading = response.text();

  abort.abort();

  await expect(reading).rejects.toThrow();
});

test('it answers 500 once the script has no answer left', async () => {
  const api = buildScriptedModelAPI([]);

  const response = await api.answerRequest(new Request('https://loop-model.test/v1/responses'));

  expect(response.status).toBe(500);
});
