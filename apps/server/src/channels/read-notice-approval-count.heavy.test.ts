import { expect, test } from 'bun:test';
import { buildProposalCoreDeps } from '@heynixie/api';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import { readNoticeApprovalCount } from './read-notice-approval-count';

async function setupTest() {
  const api = await startTestAPI();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token);

  const deps = buildProposalCoreDeps(api.context, {
    readMemory: () => null,
    runInForceSeed: () => Promise.resolve(),
  });

  return {
    askToSend: (thread: string) =>
      withWriteTransaction(api.context.log.writer, (tx) =>
        writeActionProposal(
          tx,
          { log: api.context.log, clock: api.context.clock, definitions: api.context.definitions },
          {
            definitions: api.context.definitions(),
            thread,
            callSequence: 1,
            tool: 'mail.send',
            effects: ['send'],
            cause: 'no_rule',
            input: { to: 'harbour@example.org' },
            destinations: [{ value: 'harbour@example.org', replyTarget: false }],
          },
        ),
      ),
    deferFirst: async () => {
      const listed = await client.approvals.listItems();

      const [item] = listed.items;

      await client.approvals.answerProposal({
        proposalID: item?.proposal.proposalID ?? 'missing',
        actionHash: item?.proposal.actionHash ?? 'missing',
        choice: 'defer',
        deferUntil: new Date(api.clock.now() + 2 * 60 * 60 * 1000),
        clientActionID: crypto.randomUUID(),
      });
    },
    readCount: () => readNoticeApprovalCount(api.context, deps, () => null),
  };
}

test('#readNoticeApprovalCount counts the pending proposal and leaves out the deferred one', async () => {
  const ctx = await setupTest();

  await ctx.askToSend('conversation');
  await ctx.askToSend('conversation-two');
  await ctx.deferFirst();

  const count = await ctx.readCount();

  expect(count).toBe(1);
});
