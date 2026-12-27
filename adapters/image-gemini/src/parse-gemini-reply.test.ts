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
  { status: 403, message: 'The key may not use this model.' },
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

test('it accounts for image and thinking tokens separately', () => {
  const response = new Response();

  const body = {
    steps: [{ type: 'model_output', content: [{ type: 'image', data: 'AQID' }] }],
    usage: {
      total_input_tokens: 100,
      total_thought_tokens: 200,
      output_tokens_by_modality: [{ modality: 'image', tokens: 1120 }],
    },
  };

  const reply = parseGeminiReply(response, JSON.stringify(body), 'gemini-nano-banana-3');

  expect(reply).toMatchObject({ kind: 'image', reportedDollars: 0.03525 });
});

test('it prices a billed text-only response from its usage', () => {
  const body = {
    steps: [{ type: 'model_output', content: [{ type: 'text', text: 'No picture' }] }],
    usage: {
      total_input_tokens: 100,
      output_tokens_by_modality: [{ modality: 'text', tokens: 100 }],
    },
  };

  const reply = parseGeminiReply(new Response(), JSON.stringify(body), 'gemini-nano-banana-3');

  expect(reply).toMatchObject({ kind: 'refused', reportedDollars: 0.0009 });
});

test('it charges input and thinking when the provider reports no output tokens', () => {
  const body = {
    steps: [],
    usage: {
      total_input_tokens: 100,
      total_thought_tokens: 20,
      total_output_tokens: 0,
      output_tokens_by_modality: [],
    },
  };

  const answer = parseGeminiReply(new Response(), JSON.stringify(body), 'gemini-nano-banana-3');

  expect(answer).toMatchObject({ kind: 'refused', reportedDollars: 0.0003 });
});
