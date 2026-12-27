import { expect, test } from 'bun:test';
import { parseOpenAIReply } from './parse-openai-reply.ts';

test.each([
  { stage: { moderation_stage: 'input' }, isBilled: false },
  { stage: { moderation_stage: 'output' }, isBilled: true },
  { stage: undefined, isBilled: false },
])('it reads a block at $stage as a refusal that was billed: $isBilled', (row) => {
  const reply = parseOpenAIReply(
    new Response(null, { status: 400 }),
    JSON.stringify({
      error: {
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

test.each([400, 401, 403, 408, 500, 503, 504])(
  'it names the status of another error, which cost nothing: %s',
  (status) => {
    const reply = parseOpenAIReply(
      new Response(null, { status }),
      JSON.stringify({ error: { message: 'The server had an error.' } }),
    );

    expect(reply).toStrictEqual({
      kind: 'failed',
      message: `OpenAI answered ${String(status)}: The server had an error.`,
      isBilled: false,
    });
  },
);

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

test('it charges text, input images and output images at their respective token rates', () => {
  const response = new Response();

  const body = {
    data: [{ b64_json: 'AQID' }],
    usage: { input_tokens_details: { text_tokens: 100, image_tokens: 1000 }, output_tokens: 2000 },
  };

  const reply = parseOpenAIReply(response, JSON.stringify(body), 'gpt-image-2.6-flare');

  expect(reply).toMatchObject({ kind: 'image', reportedDollars: 0.0685 });
});

test('it prices a billed image 2.5 reply even if its picture is unreadable', () => {
  const body = {
    data: [],
    usage: { input_tokens_details: { text_tokens: 100, image_tokens: 0 }, output_tokens: 1000 },
  };

  const reply = parseOpenAIReply(
    new Response(),
    JSON.stringify(body),
    'gpt-image-2.5-flare-2026-09-08',
  );

  expect(reply).toMatchObject({ kind: 'failed', reportedDollars: 0.0305 });
});
