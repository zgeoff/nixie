import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildHostPrompts } from './build-host-prompts.ts';

async function setupTest(hasOwnPrompts: boolean) {
  const prompts = buildHostPrompts(hasOwnPrompts);

  const testHost = await startTestHost({ features: [prompts.feature] });

  await testHost.capability().act('instructions.change', {
    kind: 'persona',
    text: 'You keep the seed tins.',
    base: null,
  });

  return prompts;
}

test("it renders the app's own prompt with the persona, and names it", async () => {
  const ctx = await setupTest(true);
  const prompt = await ctx.renderSession();

  expect(prompt).toStrictEqual({
    text: expect.toStartWith('You keep the seed tins.'),
    sources: [{ type: 'instructions.prompt', id: expect.any(String) }],
  });
});

test('it stands in a short prompt that quotes nothing', async () => {
  const ctx = await setupTest(false);
  const prompt = await ctx.renderSession();

  expect(prompt).toStrictEqual({ text: 'You help your human.', sources: [] });
});
