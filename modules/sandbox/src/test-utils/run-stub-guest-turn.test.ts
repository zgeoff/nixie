import { expect, test } from 'bun:test';
import type { StubRequest } from './run-stub-guest-turn';
import { runStubGuestTurn } from './run-stub-guest-turn';

test('it gives each tool call in a scripted answer its own ID in request order', async () => {
  const frame: StubRequest = {
    type: 'request',
    request: 53,
    profile: {
      api: 'anthropic-messages',
      model: 'test-model',
      baseURL: 'https://model.example.org',
      effort: 'low',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: { cacheKey: 'test', system: '', tools: [], messages: [] },
  };

  const first = { name: 'shelf.read', input: { shelf: 4 } };
  const second = { name: 'shelf.read', input: { shelf: 8 } };

  const answer = await runStubGuestTurn(frame, { toolUses: [first, second] }, null);

  expect(answer).toMatchObject({
    type: 'answer',
    stop: 'calls',
    message: {
      content: [
        { type: 'call', id: 'test-53', ...first },
        { type: 'call', id: 'test-53-1', ...second },
      ],
    },
  });
});
