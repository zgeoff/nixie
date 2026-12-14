import { expect, test } from 'bun:test';
import { parseFencedResult } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

function setupTest() {
  return {
    startWithdrawTool: async () => {
      const textBlock = z.object({ type: z.literal('text'), text: z.string() });
      const answerSchema = z.object({ content: z.array(textBlock) });

      const nixie = await startInProcessNixie({
        isGoogleOff: true,
        isDevicesOff: true,
        isMcpOff: true,
        isComputerOff: true,
        isCodeOff: true,
        extraRulesText: 'ask-memory-writes:\n  outcome: ask\n  effects: [memory_write]\n',
      });

      const api = await createTestClient(nixie);

      // The deployment holds no rule that allows a memory write, so the call waits as an action
      // proposal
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

      return { nixie, api, propose, readLastResult };
    },
  };
}

test('it withdraws an open proposal of the caller by its short ID, and the list drops it', async () => {
  const base = setupTest();

  const ctx = await base.startWithdrawTool();
  const proposed = await ctx.propose('Keeps two cats');

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.withdraw', input: { proposalID: proposed.shortID } } },
    { text: 'Withdrawn.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Never mind that one.' }, 'Withdrawn.');

  const withdrawn = ctx.readLastResult();

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.list_pending', input: {} } },
    { text: 'Nothing waits.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'What waits?' }, 'Nothing waits.');

  expect([withdrawn.result, ctx.readLastResult().result]).toStrictEqual([
    { status: 'withdrawn' },
    { proposals: [] },
  ]);
});

test('it says a proposal is closed when the caller withdraws it a second time', async () => {
  const base = setupTest();

  const ctx = await base.startWithdrawTool();
  const proposed = await ctx.propose('Keeps two cats');

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'proposal.withdraw', input: { proposalID: proposed.shortID } } },
    { text: 'Withdrawn.' },
    { toolUse: { name: 'proposal.withdraw', input: { proposalID: proposed.shortID } } },
    { text: 'Closed already.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Never mind.' }, 'Withdrawn.');
  await sendClientMessage(ctx.api.client, { text: 'Again.' }, 'Closed already.');

  expect(ctx.readLastResult().result).toStrictEqual({ status: 'closed' });
});
