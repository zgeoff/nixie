import { expect, test } from 'bun:test';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true });

  return { nixie };
}

test('it queues one action for an equal queued call 2 steps after a host kill between the first call and its result', async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const sendAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          {
            type: 'call' as const,
            id: 'toolu_1',
            name: 'test.send',
            input: { to: 'team', body: 'The bed notes.' },
          },
        ],
        source,
      },
      usage,
    },
  };

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'The bed notes are queued.' }],
        source,
      },
      usage,
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.provider.addReplies({ kind: 'success', result: { sent: 'the bed notes' } });

  await first.request('arm', { point: 'queue.commit.after', times: 1 });
  await first.request('addLoopReplies', { replies: [sendAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('queue.commit.after');
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [sendAnswer, textAnswer] });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.thread === 'conversation',
  );

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();
  const allActions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const actions = allActions.filter((action) => action.taskID === 'conversation');

  expect({
    facts: collectLoopFacts(records, actions),
    actions: actions.map((action) => action.tool),
    sends: ctx.nixie.provider.calls.map((call) => call.body),
  }).toStrictEqual({
    facts: {
      calls: [
        {
          callKey: expect.any(String),
          tool: 'test.send',
          outcomes: ['result'],
          inputs: 1,
          actions: [0],
        },
        {
          callKey: expect.any(String),
          tool: 'test.send',
          outcomes: ['result'],
          inputs: 1,
          actions: [0],
        },
      ],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 3,
      repeatedRequests: 0,
      messages: 3,
      requestEnds: [],
      turnEnds: ['finished'],
      keptReplies: 1,
      voidedKeptReplies: 0,
    },
    actions: ['test.send'],
    sends: [{ to: 'team', body: 'The bed notes.' }],
  });
});

test("it queues a second action for an equal call in a turn's first step after the turn before queued one", async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const sendAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          {
            type: 'call' as const,
            id: 'toolu_1',
            name: 'test.send',
            input: { to: 'team', body: 'The bed notes.' },
          },
        ],
        source,
      },
      usage,
    },
  };

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'The bed notes are queued.' }],
        source,
      },
      usage,
    },
  };

  const nixie = ctx.nixie.harness.start();

  await nixie.ready;

  await ctx.nixie.waitForQueueCheck();
  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.provider.addReplies(
    { kind: 'success', result: { sent: 'the bed notes' } },
    { kind: 'success', result: { sent: 'the bed notes' } },
  );

  await nixie.request('addLoopReplies', {
    replies: [sendAnswer, textAnswer, sendAnswer, textAnswer],
  });

  ignoreRejection(
    nixie.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const firstTurn = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  ignoreRejection(
    nixie.request('sendMessage', { thread: 'conversation', text: 'Send them again.' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > firstTurn.sequence,
  );

  const actions = await ctx.nixie.readActions();

  const queued = actions.filter((action) => action.taskID === 'conversation');

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'action.outcome' && record.payload['actionID'] === queued.at(-1)?.actionID,
  );

  await nixie.kill();

  expect({
    actions: queued.map((action) => action.tool),
    sends: ctx.nixie.provider.calls.map((call) => call.body),
  }).toStrictEqual({
    actions: ['test.send', 'test.send'],
    sends: [
      { to: 'team', body: 'The bed notes.' },
      { to: 'team', body: 'The bed notes.' },
    ],
  });
});
