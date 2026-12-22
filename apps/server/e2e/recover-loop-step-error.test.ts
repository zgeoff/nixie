import { expect, test } from 'bun:test';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true });

  return { nixie };
}

test('it sends the request a step error failed again only after its retry delay, once, across a host kill during the delay', async () => {
  const ctx = await setupTest();

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Bed 3 holds kale.' }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      usage: {
        uncachedInputTokens: 300,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 20,
      },
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await first.request('addLoopReplies', { replies: [{ kind: 'close' }] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' }),
    'a failed send never starts the turn that the test waits for',
  );

  const errored = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_errored' && record.thread === 'conversation',
  );

  const erroredAtMs = ctx.nixie.harness.now();
  const dueAtMs = Number(errored.payload['claimableAt']);

  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [textAnswer] });

  await ctx.nixie.harness.advance(dueAtMs - 1 - ctx.nixie.harness.now(), {
    settle: true,
    settleTimeoutMs: 10_000,
  });

  const recordsBeforeDue = await ctx.nixie.readRecords();

  await ctx.nixie.harness.advance(1000);

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await second.kill();

  const records = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();

  expect({
    isDueAfterError: dueAtMs > erroredAtMs,
    requestsBeforeDue: collectLoopFacts(
      recordsBeforeDue.filter((record) => record.thread === 'conversation'),
      actions,
    ).requests,
    facts: collectLoopFacts(
      records.filter((record) => record.thread === 'conversation'),
      actions,
    ),
  }).toStrictEqual({
    isDueAfterError: true,
    requestsBeforeDue: 1,
    facts: {
      calls: [],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 2,
      repeatedRequests: 1,
      messages: 1,
      requestEnds: ['failed:guest uncounted'],
      turnEnds: ['finished'],
      keptReplies: 1,
      voidedKeptReplies: 0,
    },
  });
});

test('it holds the conversation for you with its third request open after 3 host kills mid-request, ending that request first and sending no fourth', async () => {
  const ctx = await setupTest();

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Bed 3 holds kale.' }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      usage: {
        uncachedInputTokens: 300,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 20,
      },
    },
  };

  const heldAnswer = { ...textAnswer, when: 'on_release' as const };
  const first = ctx.nixie.harness.start([{ point: 'loop.request.sent', times: 1 }]);

  await first.ready;

  await first.request('addLoopReplies', { replies: [heldAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('loop.request.sent');
  await first.kill();

  const second = ctx.nixie.harness.start([{ point: 'loop.request.sent', times: 1 }]);

  await second.ready;

  await second.request('addLoopReplies', { replies: [heldAnswer] });
  await second.waitForArrival('loop.request.sent');
  await second.kill();

  const third = ctx.nixie.harness.start([{ point: 'loop.request.sent', times: 1 }]);

  await third.ready;

  await third.request('addLoopReplies', { replies: [heldAnswer] });
  await ctx.nixie.advanceUntilArrival(third, 'loop.request.sent', { stepMs: 10_000, maxSteps: 6 });
  await third.kill();

  const fourth = ctx.nixie.harness.start();

  await fourth.ready;

  await fourth.request('addLoopReplies', { replies: [textAnswer] });

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'task.step_errored' &&
      record.thread === 'conversation' &&
      record.payload['reason'] === 'requests_unanswered',
  );

  await ctx.nixie.harness.advance(600_000, { settle: true, settleTimeoutMs: 10_000 });
  await fourth.kill();

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();
  const tasks = await ctx.nixie.readTasks();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const lastEnd = records.findLast((record) => record.kind === 'model.request_ended');

  const held = records.find(
    (record) =>
      record.kind === 'task.step_errored' && record.payload['reason'] === 'requests_unanswered',
  );

  expect({
    facts: collectLoopFacts(records, actions),
    errors: records
      .filter((record) => record.kind === 'task.step_errored')
      .map((record) => record.payload['reason']),
    isEndBeforeHold: Number(lastEnd?.sequence) < Number(held?.sequence),
    state: tasks.find((task) => task.id === 'conversation')?.state,
  }).toStrictEqual({
    facts: {
      calls: [],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 3,
      repeatedRequests: 2,
      messages: 0,
      requestEnds: ['interrupted uncounted', 'interrupted uncounted', 'interrupted uncounted'],
      turnEnds: [],
      keptReplies: 0,
      voidedKeptReplies: 0,
    },
    errors: ['interrupted', 'requests_unanswered'],
    isEndBeforeHold: true,
    state: 'waiting',
  });
});

test('it holds the conversation for you after its guest dies at 3 requests in a row, and sends no fourth', async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie.harness.start();

  await nixie.ready;

  await nixie.request('addLoopReplies', {
    replies: [{ kind: 'close' }, { kind: 'close' }, { kind: 'close' }],
  });

  ignoreRejection(
    nixie.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.advanceUntilRecord(
    60_000,
    20,
    (record) =>
      record.kind === 'task.step_errored' &&
      record.thread === 'conversation' &&
      record.payload['reason'] === 'requests_unanswered',
  );

  await ctx.nixie.harness.advance(600_000, { settle: true, settleTimeoutMs: 10_000 });
  await nixie.kill();

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();
  const tasks = await ctx.nixie.readTasks();

  const records = allRecords.filter((record) => record.thread === 'conversation');

  expect({
    facts: collectLoopFacts(records, actions),
    errors: records
      .filter((record) => record.kind === 'task.step_errored')
      .map((record) => record.payload['reason']),
    state: tasks.find((task) => task.id === 'conversation')?.state,
  }).toStrictEqual({
    facts: {
      calls: [],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 3,
      repeatedRequests: 2,
      messages: 0,
      requestEnds: ['failed:guest uncounted', 'failed:guest uncounted', 'failed:guest uncounted'],
      turnEnds: [],
      keptReplies: 0,
      voidedKeptReplies: 0,
    },
    errors: ['guest', 'guest', 'guest', 'requests_unanswered'],
    state: 'waiting',
  });
});
