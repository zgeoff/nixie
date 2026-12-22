import { expect, test } from 'bun:test';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

test('it leaves the action unknown and calls no provider when nixie dies after the attempt record', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await first.request('arm', { point: 'attempt.record.after' });

  ctx.nixie.model.addReplies({ text: 'Hi.' });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Hello.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const firstEnd = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.model.addReplies({
    toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } },
  });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('attempt.record.after');
  await first.kill();

  const rerunFrom = ctx.nixie.model.requests.length;

  ctx.nixie.model.addReplies({ text: 'I could not tell whether it was sent.' });

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.advanceUntilRecord(
    10_000,
    10,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > firstEnd.sequence,
  );

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread !== 'queue-check');
  const queued = records.filter((record) => record.kind === 'action.queued');
  const actionID = String(queued[0]?.payload['actionID']);

  const rerunRequest = ctx.nixie.model.requests
    .slice(rerunFrom)
    .find((request) => request.path === '/v1/messages');

  invariant(rerunRequest?.body);

  const oracle = await runOracle(ctx.nixie);

  expect(queued).toHaveLength(1);

  expect(
    records.filter((record) => record.kind === 'action.outcome').map((record) => record.payload),
  ).toStrictEqual([
    {
      actionID,
      tool: 'test.send',
      status: 'unknown',
      attempt: 1,
      reason: 'attempt_without_result',
      ownerReason: 'no_reconcile',
    },
  ]);

  expect(
    records
      .filter((record) => record.kind === 'tool_result')
      .map((record) => [record.payload['outcome'], record.payload['actionID']]),
  ).toStrictEqual([['unknown', actionID]]);

  expect(ctx.nixie.provider.calls).toStrictEqual([]);
  expect(JSON.stringify(rerunRequest.body.messages)).toInclude('Hi.');
  expect(JSON.stringify(rerunRequest.body.messages)).toInclude('tool_result');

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

test('it leaves the action unknown and calls the provider once when nixie dies before the result commits', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await first.request('arm', { point: 'attempt.result.before' });

  ctx.nixie.model.addReplies({ text: 'Hi.' });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Hello.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const firstEnd = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.model.addReplies({
    toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } },
  });

  ctx.nixie.provider.addReplies({ kind: 'success', result: { delivered: true } });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('attempt.result.before');
  await first.kill();

  const rerunFrom = ctx.nixie.model.requests.length;

  ctx.nixie.model.addReplies({ text: 'I could not tell whether it was sent.' });

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.advanceUntilRecord(
    10_000,
    10,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > firstEnd.sequence,
  );

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread !== 'queue-check');
  const queued = records.filter((record) => record.kind === 'action.queued');
  const actionID = String(queued[0]?.payload['actionID']);

  const rerunRequest = ctx.nixie.model.requests
    .slice(rerunFrom)
    .find((request) => request.path === '/v1/messages');

  invariant(rerunRequest?.body);

  const oracle = await runOracle(ctx.nixie);

  expect(queued).toHaveLength(1);

  expect(
    records.filter((record) => record.kind === 'action.outcome').map((record) => record.payload),
  ).toStrictEqual([
    {
      actionID,
      tool: 'test.send',
      status: 'unknown',
      attempt: 1,
      reason: 'attempt_without_result',
      ownerReason: 'no_reconcile',
    },
  ]);

  expect(
    records
      .filter((record) => record.kind === 'tool_result')
      .map((record) => [record.payload['outcome'], record.payload['actionID']]),
  ).toStrictEqual([['unknown', actionID]]);

  expect(ctx.nixie.provider.calls).toStrictEqual([
    { idempotencyKey: actionID, body: { to: 'team', body: 'The summary.' } },
  ]);

  expect(JSON.stringify(rerunRequest.body.messages)).toInclude('Hi.');
  expect(JSON.stringify(rerunRequest.body.messages)).toInclude('tool_result');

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
