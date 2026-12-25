import { expect, test } from 'bun:test';
import { instructions } from '@heynixie/instructions';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildTestSession } from './build-test-session.ts';

async function setupTest() {
  const testHost = await startTestHost({
    features: [instructions({ isOwner: (actor) => actor.id === 'owner' }).feature],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
  });

  return {
    session: buildTestSession({
      owner: testHost.capability(),
      assistant: testHost.host.capability({ id: 'assistant', label: 'Assistant' }, []),
    }),
  };
}

test('it gives a done act back with its value', async () => {
  const ctx = await setupTest();

  const result = await ctx.session.act('owner', 'instructions.edit', {
    prompt: 'persona',
    version: null,
    body: 'You are Wren.',
  });

  expect(result).toStrictEqual({ kind: 'done', value: expect.anything() });
});

test('it gives an act on an operation the role cannot reach back as invalid, with the result as detail', async () => {
  const ctx = await setupTest();

  const result = await ctx.session.act('assistant', 'instructions.edit', {
    prompt: 'persona',
    version: null,
    body: 'You are Wren.',
  });

  expect(result).toStrictEqual({
    kind: 'invalid',
    detail: '{"kind":"unreachable","operation":"instructions.edit"}',
  });
});
