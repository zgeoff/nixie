import { expect, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { parseFencedResult } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const pendingSchema = z.array(z.object({ proposalID: z.string() }));
  const textBlock = z.object({ type: z.literal('text'), text: z.string() });
  const answerSchema = z.object({ content: z.array(textBlock) });

  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  const propose = async (text: string) => {
    nixie.guest.addReplies(
      { toolUse: { name: 'memory.remember', input: { gist: 'a gist', topic: 'a topic', text } } },
      { text: 'Noted.' },
    );

    await sendClientMessage(api.client, { text: `Note down: ${text}` }, 'Noted.');

    const listed = await runHostCommand(nixie.configPath, ['memory-pending']);

    const proposals = pendingSchema.parse(JSON.parse(listed.stdout));
    const newest = proposals.at(-1);

    invariant(newest);

    const read = await api.client.approvals.readProposals({ proposalIDs: [newest.proposalID] });

    return { proposalID: newest.proposalID, shortID: read.proposals[0]?.proposal.shortID ?? '' };
  };

  const readLastResult = () => {
    const last = nixie.toolResults.at(-1);

    invariant(last);

    const answer = answerSchema.parse(JSON.parse(last.result));

    return {
      name: last.name,
      result:
        last.name === 'proposal.withdraw'
          ? z.object({ structuredContent: z.unknown() }).parse(JSON.parse(last.result))
              .structuredContent
          : parseFencedResult(answer),
    };
  };

  return { nixie, api, propose, readLastResult };
}

test('it lists a memory proposal of the conversation with its change, gist, topic and text', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.propose('Keeps two cats');

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.list_pending', input: { by: 'me', text: true } } },
    { text: 'One waits.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'What waits?' }, 'One waits.');

  expect(ctx.readLastResult()).toMatchObject({
    name: 'proposal.list_pending',
    result: {
      proposals: [
        {
          shortID: proposed.shortID,
          family: 'memory',
          task: null,
          state: 'pending',
          change: 'add',
          gist: 'a gist',
          topic: 'a topic',
          text: 'Keeps two cats',
        },
      ],
    },
  });
});

test("it lists none of the conversation's proposals under tasks when it started no task", async () => {
  const ctx = await setupTest();

  await ctx.propose('Keeps two cats');

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.list_pending', input: { by: 'tasks' } } },
    { text: 'None.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'What do my tasks hold?' }, 'None.');

  expect(ctx.readLastResult().result).toStrictEqual({ proposals: [] });
});

test('it lists a proposal of the conversation under tasks once a task it started merged into it', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.propose('Keeps two cats');

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Cat note',
          brief: 'Save that the owner keeps two cats.',
          memory: 'read',
          tools: ['memory.remember'],
        },
      },
    },
    { text: 'Started.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    {
      toolUse: {
        name: 'memory.remember',
        input: { gist: 'a gist', topic: 'a topic', text: 'Keeps two cats' },
      },
    },
    { text: 'Saved.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Start the cat note.' }, 'Started.');

  await waitForCondition(
    () => ctx.nixie.toolResults.filter((result) => result.name === 'memory.remember').length >= 2,
  );

  ctx.nixie.guest.addKindReplies(
    'conversation',
    { toolUse: { name: 'proposal.list_pending', input: { by: 'tasks' } } },
    { text: 'One waits.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'What do my tasks hold?' }, 'One waits.');

  expect(ctx.readLastResult().result).toMatchObject({
    proposals: [{ shortID: proposed.shortID, family: 'memory', task: null }],
  });
});

test('it lists a card as not seen yet until the user had it on screen, then as seen with the time', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.propose('Keeps two cats');

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.list_pending', input: { by: 'me' } } },
    { text: 'One waits.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'What waits?' }, 'One waits.');

  const before = ctx.readLastResult();

  await ctx.api.client.approvals.markSeen({ proposalID: proposed.proposalID });

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.list_pending', input: { by: 'me' } } },
    { text: 'Still one.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'And now?' }, 'Still one.');

  const after = ctx.readLastResult();

  expect(before).toMatchObject({ result: { proposals: [{ seen: 'not seen yet' }] } });

  expect(after).toMatchObject({
    result: { proposals: [{ seen: expect.stringMatching(/^seen \d{4}-\d{2}-\d{2}T[\d:.]+Z$/u) }] },
  });
});
