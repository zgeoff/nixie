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
  { request: 4810, type: 'failed', error: 'aborted', detail: 'the host aborted the request' },
])('it reads back a guest frame of type $type', (frame) => {
  expect(loopGuestFrameSchema.parse(frame)).toStrictEqual(frame);
});

test('it refuses a failed frame with an unknown error', () => {
  expect(() =>
    loopGuestFrameSchema.parse({
      request: 4810,
      type: 'failed',
      error: 'tired',
      detail: 'the model needs a rest',
    }),
  ).toThrow();
});

test('it refuses a guest frame of an unknown type', () => {
  expect(() => loopGuestFrameSchema.parse({ request: 4810, type: 'thinking' })).toThrow();
});

test('it refuses a guest frame with no request number', () => {
  expect(() =>
    loopGuestFrameSchema.parse({ type: 'failed', error: 'guest', detail: 'the guest died' }),
  ).toThrow();
});
