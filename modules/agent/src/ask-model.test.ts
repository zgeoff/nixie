import { expect, test } from 'bun:test';
import { askModel } from './ask-model.ts';
import type { ModelEvent, ModelProvider, ModelRequest } from './types.ts';

function setupTest(event: ModelEvent) {
  const requests: ModelRequest[] = [];

  const provider: ModelProvider = {
    stream: async function* stream(request) {
      requests.push(request);
      yield await Promise.resolve(event);
    },
  };

  return { requests, provider };
}

test('it sends one request with no tools and returns the words', async () => {
  const ctx = setupTest({
    kind: 'answer',
    stop: 'end',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: ' Digging ' }],
      source: { provider: 'test', api: 'test', model: 'small' },
    },
  });

  const words = await askModel(ctx.provider, {
    id: 'r1',
    system: 'Say what it does.',
    prompt: 'dig',
    maxTokens: 256,
    signal: new AbortController().signal,
  });

  expect(words).toBe('Digging');

  expect(ctx.requests).toStrictEqual([
    {
      cacheKey: 'r1',
      system: 'Say what it does.',
      tools: [],
      messages: [{ role: 'user', text: 'dig' }],
      maxTokens: 256,
    },
  ]);
});

test('it returns null when the model fails', async () => {
  const ctx = setupTest({ kind: 'failed', error: 'overloaded', detail: 'busy' });

  const words = await askModel(ctx.provider, {
    id: 'r1',
    system: '',
    prompt: 'dig',
    maxTokens: 256,
    signal: new AbortController().signal,
  });

  expect(words).toBeNull();
});
