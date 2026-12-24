import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';

function setupTest() {
  return startGarden();
}

test("it leaves no word of a call's input once its action is forgotten", async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'by the old well' } }] },
    { text: 'Done.' },
  );

  await ctx.say('Dig it.');
  await ctx.settle();

  const read = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  await ctx.forgetAction(read.calls[0]?.actionID ?? '');

  const traces = await ctx.readTraces('by the old well');

  expect(traces).toStrictEqual([]);
});

test("it leaves no word of a call's input when its action is forgotten before the result is kept", async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'by the old well' } }] },
    { text: 'Done.' },
  );

  ctx.hooks.acted = async (actionID) => {
    await ctx.forgetAction(actionID);
  };

  await ctx.say('Dig it.');
  await ctx.settle();

  const traces = await ctx.readTraces('by the old well');

  expect(traces).toStrictEqual([]);
});

test("it keeps a call's input when only what the result opened is forgotten", async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'by the old well' } }] },
    { text: 'Done.' },
  );

  const messageID = await ctx.say('Dig it.');

  await ctx.settle();
  await ctx.forget(messageID);
  await ctx.settle();

  const traces = await ctx.readTraces('by the old well');

  expect(traces).toContain('agent.tool-use-input');
});
