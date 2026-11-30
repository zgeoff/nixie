import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession } from '@heynixie/api/test-utils';
import { writeTaskSessionNames } from '@heynixie/coding';
import { seedJoinedSession, startTestCodingAPI } from '@heynixie/coding/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import invariant from 'tiny-invariant';

async function setupTest() {
  const api = await startTestCodingAPI();
  const laptop = await createDeviceSession(api.context, 'laptop');

  return {
    api,
    client: buildTestClient(api.url, laptop.token),
    proposeMailSend: (thread: string) =>
      withWriteTransaction(api.context.log.writer, (tx) =>
        writeActionProposal(
          tx,
          {
            log: api.context.log,
            clock: api.context.clock,
            definitions: api.context.definitions,
          },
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
  };
}

test('#approvals.listItems names the coding session that a task in the chain binds by its short ID', async () => {
  const ctx = await setupTest();

  const codingTaskID = await seedJoinedSession(ctx.api.coding, ctx.api.context, {
    id: 'cloud.3f9a1c2e.00000001',
    name: 'login fix',
    state: 'idle',
  });

  const sessionNames = await writeTaskSessionNames(ctx.api.context, [codingTaskID]);
  const shortID = await ctx.proposeMailSend(codingTaskID);
  const listed = await ctx.client.approvals.listItems();

  const item = listed.items.find((entry) => entry.proposal.shortID === shortID);
  const sessionShortID = sessionNames.get(codingTaskID);

  invariant(item !== undefined && sessionShortID !== undefined);

  expect(item.chain).toStrictEqual([
    { kind: 'message', id: 'conversation', name: 'Your message: Join my session.' },
    { kind: 'coding', id: sessionShortID, name: 'login fix' },
  ]);
});
