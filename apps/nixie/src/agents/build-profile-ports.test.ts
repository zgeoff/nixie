import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { readTestChoice } from '../test-utils/read-test-choice.ts';

function setupTest() {
  return startAssistantTestHost([{ text: 'I put the sketch in the folder.' }]);
}

test('it sends a new turn to the preferred model of the installed agent', async () => {
  const ctx = await setupTest();
  const choice = await readTestChoice(ctx.nixie.you, 'shed');

  const models = await ctx.nixie.you.act('models.choose', {
    agentModels: {
      quick: {
        choice,
        about: 'Short questions',
      },
    },
  });

  invariant(models.kind === 'done');

  const agents = await ctx.nixie.you.act('agents.list', {});

  invariant(agents.kind === 'done');

  const agentID = agents.value.defaultAgentID;

  invariant(agentID !== null);

  const changed = await ctx.nixie.you.act('agents.edit', { agentID, model: 'quick' });

  invariant(changed.kind === 'done');

  await ctx.nixie.you.act('conversation.post', { text: 'Where is the sketch?' });

  await waitFor(() => {
    expect(ctx.usedModels).toStrictEqual(['orchard-small']);
  });
});
