import { expect, test } from 'bun:test';
import { parseOpenAIReply } from './parse-openai-reply.ts';

test.each([
  { stage: { moderation_stage: 'input' }, isBilled: false },
  { stage: { moderation_stage: 'output' }, isBilled: true },
  { stage: { moderation_stage: 'unknown' }, isBilled: true },
  { stage: undefined, isBilled: true },
])('it reads a block at $stage as a refusal that was billed: $isBilled', (row) => {
  const reply = parseOpenAIReply(
    new Response(null, { status: 400 }),
    JSON.stringify({
      error: {
        type: 'image_generation_user_error',
        code: 'moderation_blocked',
        message: 'Your request was rejected.',
        moderation_details: row.stage,
      },
    }),
  );

  expect(reply).toStrictEqual({
    kind: 'refused',
    message: 'Your request was rejected.',
    isBilled: row.isBilled,
  });
});

test.each([
  { status: 400, isBilled: false },
  { status: 503, isBilled: false },
  { status: 408, isBilled: true },
  { status: 500, isBilled: true },
  { status: 504, isBilled: true },
])('it names the status of another error, and says whether it may be billed: $status', (row) => {
  const reply = parseOpenAIReply(
    new Response(null, { status: row.status }),
    JSON.stringify({ error: { message: 'The server had an error.' } }),
  );

  expect(reply).toStrictEqual({
    kind: 'failed',
    message: `OpenAI answered ${String(row.status)}: The server had an error.`,
    isBilled: row.isBilled,
  });
});

test('it reads an error about the prompt alone as a refusal that cost nothing', () => {
  const reply = parseOpenAIReply(
    new Response(null, { status: 400 }),
    JSON.stringify({ error: { type: 'image_generation_user_error', message: 'Too vague.' } }),
  );

  expect(reply).toStrictEqual({ kind: 'refused', message: 'Too vague.', isBilled: false });
});

test.each([
  { status: 401, message: 'OpenAI refused the API key.' },
  { status: 403, message: 'OpenAI refused the API key, or the key may not use this model.' },
])('it leaves out what OpenAI says of a key it refuses with $status', (row) => {
  const reply = parseOpenAIReply(
    new Response(null, { status: row.status }),
    JSON.stringify({ error: { message: 'Incorrect API key provided: pear****pear.' } }),
  );

  expect(reply).toStrictEqual({
    kind: 'failed',
    message: row.message,
    isBilled: false,
  });
});

test('it reads a rate limit with the time that it names', () => {
  const reply = parseOpenAIReply(
    new Response(null, { status: 429, headers: { 'retry-after': '7' } }),
    'no JSON',
  );

  expect(reply).toStrictEqual({
    kind: 'rate-limited',
    message: 'OpenAI answered 429: it gave no reason',
    retryAfterMs: 7000,
  });
});

test.each(['{"data":[]}', '{"data":[{"b64_json":"no base64"}]}', 'no JSON'])(
  'it reads an answer with no picture as a failure that may be billed: %s',
  (text) => {
    const reply = parseOpenAIReply(new Response(null, { status: 200 }), text);

    expect(reply).toMatchObject({ kind: 'failed', isBilled: true });
  },
);
