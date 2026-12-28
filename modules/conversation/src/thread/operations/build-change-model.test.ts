import { expect, test } from 'bun:test';
import { startThreadHost } from '../../test-utils/start-thread-host.ts';

function setupTest() {
  return startThreadHost({
    checkModel: (_wired, asked) => Promise.resolve(asked.model === 'pebble'),
  });
}

test('it keeps the model you choose for one thread and no other', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Six words.' }, { text: 'Six words.' });

  const first = await ctx.createThread('Describe a lighthouse.');
  const second = await ctx.createThread('Describe a harbour.');

  await ctx.settle();

  const changed = await ctx.you().act('conversation.change-model', {
    threadID: first.threadID,
    agentID: 'agent-original',
    model: { provider: 'orchard', model: 'pebble' },
  });

  ctx.scriptChat({ text: 'Again.' }, { text: 'Again.' });

  await ctx.send(first.threadID, 'Once more.');
  await ctx.send(second.threadID, 'Once more.');
  await ctx.settle();

  const models = Object.fromEntries(ctx.inboxes.map((inbox) => [inbox.threadID, inbox.model]));

  expect({ changed, models }).toMatchObject({
    changed: { kind: 'done', value: { model: 'pebble', effective: 'next-turn' } },
    models: {
      [first.threadID]: { provider: 'orchard', model: 'pebble' },
      [second.threadID]: null,
    },
  });
});

test('it refuses a model that nothing knows, and an agent that is not in the thread', async () => {
  const ctx = await setupTest();

  const unknown = await ctx.you().act('conversation.change-model', {
    threadID: 'conversation',
    agentID: 'agent-original',
    model: { provider: 'orchard', model: 'boulder' },
  });

  const stranger = await ctx.you().act('conversation.change-model', {
    threadID: 'conversation',
    agentID: 'slate',
    model: { provider: 'orchard', model: 'pebble' },
  });

  expect({ unknown, stranger }).toMatchObject({
    unknown: { kind: 'refused', refusal: { kind: 'unknown-model' } },
    stranger: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});
