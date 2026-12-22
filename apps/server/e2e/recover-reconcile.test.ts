import { expect, test } from 'bun:test';
import { createTestClient, runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

test.each([
  {
    answer: 'found',
    sendReplies: [{ kind: 'success', result: { delivered: true, ref: 'msg-1111' } }],
    checkReply: { kind: 'found', result: { delivered: true, ref: 'msg-4821' } },
    sends: 1,
    outcome: { status: 'done', attempt: 1, reason: null },
    savedResults: ['{"delivered":true,"ref":"msg-4821"}'],
    ownerAttempts: [],
  },
  {
    answer: 'not_found',
    sendReplies: [
      { kind: 'success', result: { delivered: true, ref: 'msg-2222' } },
      { kind: 'success', result: { delivered: true, ref: 'msg-7300' } },
    ],
    checkReply: { kind: 'not_found' },
    sends: 2,
    outcome: { status: 'done', attempt: 2, reason: null },
    savedResults: ['{"delivered":true,"ref":"msg-7300"}'],
    ownerAttempts: [],
  },
  {
    answer: 'inconclusive',
    sendReplies: [{ kind: 'success', result: { delivered: true, ref: 'msg-3333' } }],
    checkReply: { kind: 'inconclusive' },
    sends: 1,
    outcome: { status: 'unknown', attempt: 1, reason: 'ambiguous', ownerReason: 'inconclusive' },
    savedResults: [],
    ownerAttempts: [1],
  },
] as const)(
  'it records a $answer check answer, once, when nixie dies before a checked send commits its result',
  async (row) => {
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

    await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');
    await ctx.nixie.markKnownPlace('team');

    ctx.nixie.model.addReplies({
      toolUse: {
        name: 'mcp__nixie__test_send_checked',
        input: { to: 'team', body: 'The summary.' },
      },
    });

    ctx.nixie.provider.addReplies(...row.sendReplies);
    ctx.nixie.provider.addCheckReplies(row.checkReply);

    ignoreRejection(
      first.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' }),
      'the test kills nixie, which can end the request with no answer',
    );

    await first.waitForArrival('attempt.result.before');
    await first.kill();

    ctx.nixie.model.addReplies(
      { text: 'I checked the delivery.' },
      { text: 'The result arrived.' },
    );

    const second = ctx.nixie.harness.start();

    await second.ready;

    const outcome = await ctx.nixie.advanceUntilRecord(
      10_000,
      20,
      (record) => record.kind === 'action.outcome' && record.thread === 'conversation',
    );

    // The first reply can finish before reconciliation does. The outcome wakes a second
    // turn in that case, so wait for the turn that read it.
    await ctx.nixie.advanceUntilRecord(
      10_000,
      10,
      (record) =>
        record.kind === 'model.turn_ended' &&
        record.thread === 'conversation' &&
        record.sequence > outcome.sequence,
    );

    const api = await createTestClient(second);
    const owed = await api.client.approvals.listItems();

    await second.kill();

    const allRecords = await ctx.nixie.readRecords();

    const records = allRecords.filter((record) => record.thread !== 'queue-check');

    const actionID = String(
      records.find((record) => record.kind === 'action.queued')?.payload['actionID'],
    );

    const lastRequest = ctx.nixie.model.requests.findLast(
      (request) => request.path === '/v1/messages',
    );

    const requestText = (lastRequest?.body?.messages ?? [])
      .flatMap((message) =>
        typeof message.content === 'string'
          ? [message.content]
          : z
              .array(z.looseObject({ text: z.string().optional() }))
              .parse(message.content)
              .map((block) => block.text ?? ''),
      )
      .join('\n');

    const savedResults = [
      ...requestText.matchAll(/<tool-result[^>]*>\n(?<result>.*)\n<\/tool-result/gu),
    ].map((match) => match.groups?.['result']);

    const oracle = await runOracle(ctx.nixie);

    expect(outcome.payload).toStrictEqual({ actionID, tool: 'test.send_checked', ...row.outcome });

    expect(
      records
        .filter((record) => record.kind === 'action.reconcile_checked')
        .map((record) => record.payload['answer']),
    ).toStrictEqual([row.answer]);

    expect(ctx.nixie.provider.calls.map((call) => call.idempotencyKey)).toStrictEqual(
      Array.from({ length: row.sends }, () => actionID),
    );

    expect(ctx.nixie.provider.checkCalls).toHaveLength(1);
    expect(savedResults).toStrictEqual([...row.savedResults]);

    expect(
      owed.unknownOutcomes.map((item) => [
        item.action.actionID,
        item.action.reason,
        item.action.attempts.map((attempt) => attempt.attempt),
        item.action.checks.map((check) => check.answer),
      ]),
    ).toStrictEqual(
      row.ownerAttempts.map((attempt) => [actionID, 'inconclusive', [attempt], ['inconclusive']]),
    );

    expect(
      records
        .filter((record) => record.kind === 'action.outcome')
        .map((record) => record.payload['status']),
    ).toStrictEqual([row.outcome.status]);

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
  },
);

test('it retries a keyed send under the same key when nixie dies before the result commits', async () => {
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

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');
  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.model.addReplies({
    toolUse: { name: 'mcp__nixie__test_send_keyed', input: { to: 'team', body: 'The summary.' } },
  });

  ctx.nixie.provider.addReplies(
    { kind: 'success', result: { delivered: true } },
    { kind: 'success', result: { delivered: true } },
  );

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('attempt.result.before');
  await first.kill();

  ctx.nixie.model.addReplies({ text: 'I checked the delivery.' }, { text: 'The result arrived.' });

  const second = ctx.nixie.harness.start();

  await second.ready;

  const outcome = await ctx.nixie.advanceUntilRecord(
    10_000,
    20,
    (record) => record.kind === 'action.outcome' && record.thread === 'conversation',
  );

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread !== 'queue-check');

  const actionID = String(
    records.find((record) => record.kind === 'action.queued')?.payload['actionID'],
  );

  expect(outcome.payload).toStrictEqual({
    actionID,
    tool: 'test.send_keyed',
    status: 'done',
    attempt: 2,
    reason: null,
  });

  expect(ctx.nixie.provider.calls.map((call) => call.idempotencyKey)).toStrictEqual([
    actionID,
    actionID,
  ]);
});
