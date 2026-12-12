import { expect, test } from 'bun:test';
import { createTestClient, runOracle, startE2ENixie } from '@heynixie/server/test-utils';

async function setupTest() {
  // the suite tests the Agent SDK harness: on the loop harness a restart revives a started task
  // that waits with every message read, because its committed steps keep no session boundary
  const nixie = await startE2ENixie({ isAgentSDKHarness: true });

  // a started task that asks to send, so the task waits on its proposal
  const askFromTask = async () => {
    const process = nixie.harness.start();

    await process.ready;

    const api = await createTestClient(process);

    await nixie.waitForQueueCheck();

    nixie.model.addReplies(
      {
        toolUse: {
          name: 'mcp__nixie__task_start',
          input: {
            name: 'Weekly summary',
            brief: 'Send the weekly summary to the team.',
            tools: ['test.send'],
          },
        },
      },
      { text: 'Noted.' },
      { text: 'Noted.' },
    );

    void process.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' });

    const created = await nixie.waitForRecord(
      (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
    );

    const taskID = String(created.payload['taskID']);

    await nixie.waitForRecord((record) => record.stepKey === `${taskID}:1`);
    await nixie.waitForRecord((record) => record.stepKey === 'conversation:1');

    nixie.model.addReplies(
      { toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } } },
      { text: 'I asked first.' },
    );

    void process.request('sendMessage', { thread: taskID, text: 'Send it now.' });

    await nixie.waitForRecord((record) => record.stepKey === `${taskID}:2`);

    const listed = await api.client.approvals.listItems();

    const item = listed.items.find((candidate) => candidate.proposal.kind === 'action');

    if (item === undefined) {
      throw new Error('the ask left no proposal that waits for an answer');
    }

    return { process, api, taskID, proposal: item.proposal };
  };

  return { nixie, askFromTask };
}

test('it lapses a due proposal once and wakes its task once when nixie dies before the lapse commits, on the Agent SDK harness', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askFromTask();

  ctx.nixie.model.addReplies({ text: 'It lapsed.' });

  await asked.process.kill();
  await ctx.nixie.harness.advance(4 * 86_400_000);

  const second = ctx.nixie.harness.start([
    { point: 'lapse.commit.before', kind: 'proposal', workID: asked.proposal.proposalID },
  ]);

  await second.ready;

  await ctx.nixie.advanceUntilArrival(second, 'lapse.commit.before', {
    stepMs: 3_600_000,
    maxSteps: 3,
  });

  await second.kill();

  const recordsAfterKill = await ctx.nixie.readRecords();

  const third = ctx.nixie.harness.start();

  await third.ready;

  await ctx.nixie.advanceUntilRecord(3_600_000, 3, (record) => record.kind === 'proposals.settled');
  await ctx.nixie.waitForRecord((record) => record.stepKey === `${asked.taskID}:3`);
  await ctx.nixie.harness.advance(3_600_000, { settle: true, settleTimeoutMs: 10_000 });
  await third.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  const lapses = records.filter(
    (record) => record.kind === 'proposals.settled' && record.payload['outcome'] === 'lapsed',
  );

  expect(recordsAfterKill.filter((record) => record.kind === 'proposals.settled')).toStrictEqual(
    [],
  );

  expect(lapses.map((record) => record.payload['proposalID'])).toStrictEqual([
    asked.proposal.proposalID,
  ]);

  expect(lapses.map((record) => record.thread)).toStrictEqual([asked.taskID]);

  expect(
    records
      .filter((record) => record.kind === 'task.step_committed' && record.thread === asked.taskID)
      .map((record) => record.stepKey),
  ).toStrictEqual([`${asked.taskID}:1`, `${asked.taskID}:2`, `${asked.taskID}:3`]);

  expect(ctx.nixie.provider.calls).toStrictEqual([]);

  expect(oracle).toStrictEqual({
    repeatedStepKeys: [],
    repeatedActions: [],
    strayCalls: [],
    strayReplies: [],
    heldLeases: [],
    unreadyTasks: [],
    changedEndStates: [],
    projectionDrift: [],
  });
});
