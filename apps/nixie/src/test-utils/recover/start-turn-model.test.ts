import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { startTurnModel } from './start-turn-model.ts';

async function setupTest() {
  const model = await startTurnModel(
    createTempDir('turn-model').path,
    { name: 'garden_water', input: { bed: 'ferns' } },
    'The ferns are watered.',
  );

  return {
    model,
    ask: async (content: string) => {
      const response = await fetch(`${model.url}/v1/messages`, {
        method: 'POST',
        body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: content }] }] }),
      });

      return response.text();
    },
  };
}

test('it calls the tool until a request holds a result, then gives the last answer', async () => {
  const ctx = await setupTest();
  const first = await ctx.ask('text');
  const again = await ctx.ask('text');
  const last = await ctx.ask('tool_result');

  expect(first).toInclude('garden_water');
  expect(again).toBe(first);
  expect(last).toInclude('The ferns are watered.');
  expect(ctx.model.requests).toHaveLength(3);
});

test('it leaves one request for the last answer open, and answers the next', async () => {
  const ctx = await setupTest();

  const arrived = ctx.model.holdLastAnswer();
  const held = ctx.ask('tool_result');

  await arrived;

  const next = await ctx.ask('tool_result');
  const first = await Promise.race([held, Promise.resolve('still open')]);

  expect(next).toInclude('The ferns are watered.');
  expect(first).toBe('still open');
});
