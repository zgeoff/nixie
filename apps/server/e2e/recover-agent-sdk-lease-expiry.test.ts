import { expect, test } from 'bun:test';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import invariant from 'tiny-invariant';

async function setupTest() {
  // the suite tests the Agent SDK harness, which voids the reply of a runner that lost its lease
  // and whose guest calls a tool while its turn runs; the loop harness's stale holder suite holds
  // the loop harness's cases
  const nixie = await startE2ENixie({ isAgentSDKHarness: true });

  return { nixie };
}

test('it lets runner B claim only once the renewed lease expires, never before, on the Agent SDK harness', async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie.harness.start([
    { point: 'renew.after', kind: 'task' },
    { point: 'step.commit.before', workID: 'conversation' },
  ]);

  await nixie.ready;

  ctx.nixie.model.addReplies({ text: 'Late.' }, { text: 'Hi.' });
  void nixie.request('sendMessage', { thread: 'conversation', text: 'Hello.' });

  const lateCommit = await nixie.waitForArrival('step.commit.before', 'conversation');

  await ctx.nixie.harness.advance(20_000);

  const renewal = await nixie.waitForArrival('renew.after', 'conversation');

  await ctx.nixie.harness.advance(59_999, { settle: true });

  const beforeExpiry = await ctx.nixie.readRecords();

  await ctx.nixie.harness.advance(1000);
  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');

  nixie.release(renewal);
  nixie.release(lateCommit);
  nixie.signal('SIGTERM');

  const exit = await nixie.exited;
  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(
    beforeExpiry.filter(
      (record) => record.kind === 'task.step_started' && record.thread === 'conversation',
    ),
  ).toHaveLength(1);

  expect(exit).toStrictEqual({ code: 0, signal: null });

  expect(
    records
      .filter((record) => record.kind === 'task.step_started' && record.thread === 'conversation')
      .map((record) => record.payload['generation']),
  ).toStrictEqual([1, 2]);

  expect(
    records
      .filter((record) => record.kind === 'task.step_committed' && record.thread === 'conversation')
      .map((record) => record.stepKey),
  ).toStrictEqual(['conversation:1']);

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

test("it refuses a call from runner A's guest once runner B holds the claim, and queues no action, on the Agent SDK harness", async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie.harness.start([{ point: 'renew.after', kind: 'task' }]);
  const sendReply = Promise.withResolvers<void>();
  const takeoverReply = Promise.withResolvers<void>();

  await nixie.ready;

  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } },
      gate: sendReply.promise,
    },
    { text: 'Hi.', gate: takeoverReply.promise },
    { text: 'Late.' },
  );

  void nixie.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' });

  await ctx.nixie.waitForModelCalls(1);
  await ctx.nixie.harness.advance(20_000);

  const renewal = await nixie.waitForArrival('renew.after', 'conversation');

  await ctx.nixie.harness.advance(61_000);

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_started' && record.payload['generation'] === 2,
  );

  await ctx.nixie.waitForModelCalls(2);

  sendReply.resolve();

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'tool_result' && record.thread === 'conversation',
  );

  await ctx.nixie.waitForModelCalls(3);

  nixie.release(renewal);
  takeoverReply.resolve();

  await ctx.nixie.waitForRecord((record) => record.kind === 'task.step_committed');

  nixie.signal('SIGTERM');

  const exit = await nixie.exited;
  const records = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();

  const followUp = ctx.nixie.model.requests
    .filter((request) => request.path === '/v1/messages')
    .at(2);

  invariant(followUp?.body);

  const oracle = await runOracle(ctx.nixie);

  expect(exit).toStrictEqual({ code: 0, signal: null });

  expect(
    records
      .filter((record) => record.kind === 'tool_result' && record.thread === 'conversation')
      .map((record) => record.payload['outcome']),
  ).toStrictEqual(['error']);

  expect(
    records.filter((record) => record.kind === 'action.queued' && record.thread === 'conversation'),
  ).toStrictEqual([]);

  expect(actions.filter((action) => action.taskID === 'conversation')).toStrictEqual([]);
  expect(ctx.nixie.provider.calls).toStrictEqual([]);

  expect(JSON.stringify(followUp.body.messages)).toInclude(
    "the call comes from no step that holds conversation's claim, so it queues nothing",
  );

  expect(
    records
      .filter((record) => record.kind === 'task.step_committed' && record.thread === 'conversation')
      .map((record) => record.stepKey),
  ).toStrictEqual(['conversation:1']);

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
