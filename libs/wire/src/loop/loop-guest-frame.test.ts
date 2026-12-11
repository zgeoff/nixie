import { expect, test } from 'bun:test';
import type { LoopGuestFrame } from './loop-guest-frame';
import { loopGuestFrameSchema } from './loop-guest-frame';

test.each<LoopGuestFrame>([
  {
    request: 4810,
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 120,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 40,
    },
  },
  {
    request: 4811,
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
      source: { provider: 'openai', api: 'openai-responses', model: 'gpt-test-1' },
    },
    stop: 'end',
  },
  { request: 4810, type: 'failed', error: 'aborted', detail: 'the host aborted the request' },
])('it reads back a guest frame of type $type, request $request', (frame) => {
  const result = loopGuestFrameSchema.safeParse(frame);

  expect(result.data).toStrictEqual(frame);
});

test('it refuses a failed frame with an unknown error', () => {
  const result = loopGuestFrameSchema.safeParse({
    request: 4810,
    type: 'failed',
    error: 'tired',
    detail: 'the host aborted the request',
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['error'] });
});

test('it refuses a guest frame of an unknown type', () => {
  const result = loopGuestFrameSchema.safeParse({
    request: 4810,
    type: 'thinking',
    error: 'aborted',
    detail: 'the host aborted the request',
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['type'] });
});

test('it refuses a guest frame with no request number', () => {
  const result = loopGuestFrameSchema.safeParse({
    type: 'failed',
    error: 'aborted',
    detail: 'the host aborted the request',
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['request'] });
});
