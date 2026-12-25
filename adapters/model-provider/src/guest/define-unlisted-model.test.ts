import { expect, test } from 'bun:test';
import { defineUnlistedModel } from './define-unlisted-model.ts';

function setupTest() {
  return {
    define: (model: string) =>
      defineUnlistedModel(
        {
          api: 'anthropic-messages',
          baseURL: 'https://api.anthropic.com',
          credential: { kind: 'api_key' },
          model,
          effort: 'max',
          cacheLifetime: 'short',
        },
        'anthropic',
        256_000,
      ),
  };
}

test.each(['claude-thistle-9', 'anthropic/claude-thistle-9', '~anthropic/claude-thistle-latest'])(
  'it lets %s take its effort in place of a number of tokens',
  (model) => {
    const ctx = setupTest();

    expect(ctx.define(model).compat).toStrictEqual({ forceAdaptiveThinking: true });
  },
);

test.each(['orchard-large', 'garden/claude-like'])(
  'it sets nothing of the kind for %s',
  (model) => {
    const ctx = setupTest();

    expect(ctx.define(model).compat).toBeUndefined();
  },
);

test('it sends each effort as the user picked it', () => {
  const ctx = setupTest();

  expect(ctx.define('orchard-large').thinkingLevelMap).toStrictEqual({
    low: 'low',
    medium: 'medium',
    high: 'high',
    xhigh: 'xhigh',
    max: 'max',
  });
});
