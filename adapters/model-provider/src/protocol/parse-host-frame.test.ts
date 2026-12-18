import { expect, test } from 'bun:test';
import { parseHostFrame } from './parse-host-frame.ts';

function setupTest(pictures: unknown) {
  return {
    frame: {
      type: 'request',
      request: 1,
      profile: {
        api: 'anthropic-messages',
        model: 'claude-haiku-5-5',
        baseURL: 'https://model.test',
        effort: 'medium',
        cacheLifetime: 'short',
        credential: { kind: 'api_key' },
      },
      body: {
        cacheKey: 'thread-garden',
        system: '',
        tools: [],
        messages: [{ role: 'user', text: 'What is this?', pictures }],
      },
    },
  };
}

test('it keeps the pictures of a message', () => {
  const picture = { marker: '<dropped-image/>', mediaType: 'image/png', data: 'iVBO' };
  const ctx = setupTest([picture]);

  expect(parseHostFrame(ctx.frame)).toMatchObject({
    body: { messages: [{ role: 'user', text: 'What is this?', pictures: [picture] }] },
  });
});

test('it refuses a frame with a picture that has no bytes', () => {
  const ctx = setupTest([{ mediaType: 'image/png' }]);

  expect(parseHostFrame(ctx.frame)).toBeNull();
});
