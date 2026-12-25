import { expect, test } from 'bun:test';
import { parseGeminiReply } from './parse-gemini-reply.ts';

test('it reads an answer in words alone as a refusal that was billed', () => {
  const reply = parseGeminiReply(
    new Response(null, { status: 200 }),
    JSON.stringify({
      steps: [
        { type: 'thought', content: [{ type: 'text', text: 'hm' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'I cannot draw that.' }] },
      ],
    }),
  );

  expect(reply).toStrictEqual({ kind: 'refused', message: 'I cannot draw that.', isBilled: true });
});

test('it reads a block for safety as a refusal that cost nothing', () => {
  const reply = parseGeminiReply(
    new Response(null, { status: 400 }),
    JSON.stringify({ error: { message: 'The prompt was blocked for safety.' } }),
  );

  expect(reply).toStrictEqual({
    kind: 'refused',
    message: 'The prompt was blocked for safety.',
    isBilled: false,
  });
});

test.each([
  { status: 400, message: 'The model is not found.' },
  { status: 503, message: 'The model is overloaded.' },
])('it names the status of another error, which cost nothing: $status', (row) => {
  const reply = parseGeminiReply(
    new Response(null, { status: row.status }),
    JSON.stringify({ error: { message: row.message } }),
  );

  expect(reply).toStrictEqual({
    kind: 'failed',
    message: `Gemini answered ${String(row.status)}: ${row.message}`,
    isBilled: false,
  });
});

test.each([
  { status: 401, message: 'Google refused the API key.' },
  { status: 403, message: 'Google refused the API key, or the key may not use this model.' },
])('it leaves out what Google says of a key it refuses with $status', (row) => {
  const reply = parseGeminiReply(
    new Response(null, { status: row.status }),
    JSON.stringify({ error: { message: 'API key pear****pear is not valid.' } }),
  );

  expect(reply).toStrictEqual({
    kind: 'failed',
    message: row.message,
    isBilled: false,
  });
});

test('it reads a rate limit with the time that it names', () => {
  const reply = parseGeminiReply(
    new Response(null, { status: 429, headers: { 'retry-after': '7' } }),
    'no JSON',
  );

  expect(reply).toMatchObject({ kind: 'rate-limited', retryAfterMs: 7000 });
});

test('it reads an answer that is no JSON as a failure that may be billed', () => {
  const reply = parseGeminiReply(new Response(null, { status: 200 }), 'no JSON');

  expect(reply).toMatchObject({ kind: 'failed', isBilled: true });
});
