import { expect, test } from 'bun:test';
import { parseFencedResult } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const textBlock = z.object({ type: z.literal('text'), text: z.string() });
  const answerSchema = z.object({ content: z.array(textBlock) });

  const nixie = await startInProcessNixie({
    isGoogleOff: true,
    isMcpOff: true,
    isDevicesOff: true,
    isComputerOff: true,
    isCodeOff: true,
    extraRulesText: 'ask-memory-writes:\n  outcome: ask\n  effects: [memory_write]\n',
  });

  const api = await createTestClient(nixie);

  // An ask rule holds each memory write, so the call waits as an action proposal
  const readProposal = async () => {
    const listed = await api.client.approvals.listItems();

    const newest = listed.items.at(-1);

    invariant(newest);

    return { proposalID: newest.proposal.proposalID, shortID: newest.proposal.shortID };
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

  const propose = async (text: string) => {
    nixie.guest.addReplies(
      {
        toolUse: {
          name: 'memory.remember',
          input: { gist: 'a gist', topic: 'a topic', text, eventIDs: ['1'] },
        },
      },
      { text: 'Noted.' },
    );

    await sendClientMessage(api.client, { text: `Note down: ${text}` }, 'Noted.');

    return readProposal();
  };

  return { nixie, api, propose, readLastResult, readProposal };
}

test('it lists a held memory write of the conversation as an action proposal with the line of its card', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.propose('Keeps two cats');

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.list_pending', input: { by: 'me' } } },
    { text: 'One waits.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'What waits?' }, 'One waits.');

  expect(ctx.readLastResult()).toMatchObject({
    name: 'proposal.list_pending',
    result: {
      proposals: [
        {
          shortID: proposed.shortID,
          family: 'action',
          task: null,
          state: 'pending',
          sentence: expect.toInclude('memory.remember'),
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

test('it lists a card as not seen yet until the user had it on screen, then as seen with the time', async () => {
  const ctx = await setupTest();

  ctx.nixie.guest.addReplies(
    {
      toolUses: [
        {
          name: 'memory.remember',
          input: {
            gist: 'a hobby',
            topic: 'ceramics',
            text: 'Collects blue pottery',
            eventIDs: ['1'],
          },
        },
        { name: 'proposal.list_pending', input: { by: 'me' } },
      ],
    },
    { text: 'One waits.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'I collect blue pottery. Save that and list pending cards.' },
    'One waits.',
  );

  const before = ctx.readLastResult();

  const proposed = await ctx.readProposal();

  await ctx.api.client.approvals.markSeen({ proposalID: proposed.proposalID });

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.list_pending', input: { by: 'me' } } },
    { text: 'Still one.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'And now?' }, 'Still one.');

  const after = ctx.readLastResult();

  expect(before).toMatchObject({
    result: { proposals: [{ shortID: proposed.shortID, seen: 'not seen yet' }] },
  });

  expect(after).toMatchObject({
    result: {
      proposals: [
        {
          shortID: proposed.shortID,
          seen: expect.stringMatching(/^seen \d{4}-\d{2}-\d{2}T[\d:.]+Z$/u),
        },
      ],
    },
  });
});
