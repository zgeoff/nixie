import { expect, test } from 'bun:test';
import { countFrameBytes } from './count-frame-bytes';

test("it counts each character of a frame's text by its bytes in UTF-8", () => {
  const profile = {
    harness: 'loop',
    api: 'anthropic-messages',
    model: 'claude-test-1',
    baseURL: 'http://broker.test/anthropic',
    effort: 'high',
    cacheLifetime: 'short',
    credential: { kind: 'chatgpt_plan', accountID: 'acct-1', planType: 'plus' },
  } as const;

  const empty = countFrameBytes({
    type: 'request',
    request: 7,
    profile,
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: '' }] }],
    },
  });

  const accented = countFrameBytes({
    type: 'request',
    request: 7,
    profile,
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'é🌱' }] }],
    },
  });

  expect(accented - empty).toBe(6);
});
