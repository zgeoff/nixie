import { expect, test } from 'bun:test';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true });

  const inputSchema = z.object({ messages: z.array(z.json()) });

  return { nixie, inputsSchema: z.array(inputSchema) };
}

test('it holds the conversation for you on a refused input, keeps the reason out of every payload, and sends the input to no guest again after a host kill before the step error', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start([{ point: 'loop.request.failed', times: 1 }]);

  await first.ready;

  await first.request('addLoopReplies', {
    replies: [
      {
        kind: 'answer',
        answer: {
          type: 'failed',
          error: 'invalid_request',
          detail: 'messages.0.content names a block type the model cannot read',
        },
      },
    ],
  });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('loop.request.failed');
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_errored' && record.thread === 'conversation',
  );

  await ctx.nixie.harness.advance(600_000, { settle: true, settleTimeoutMs: 10_000 });

  const readInputs = await second.request('readLoopInputs', null);

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();
  const tasks = await ctx.nixie.readTasks();

  const records = allRecords.filter((record) => record.thread === 'conversation');

  expect({
    facts: collectLoopFacts(records, actions),
    errors: records
      .filter((record) => record.kind === 'task.step_errored')
      .map((record) => record.payload['reason']),
    inputsAfterKill: ctx.inputsSchema.parse(readInputs).length,
    state: tasks.find((task) => task.id === 'conversation')?.state,
    isDetailInAPayload: JSON.stringify(allRecords.map((record) => record.payload)).includes(
      'names a block type',
    ),
  }).toStrictEqual({
    facts: {
      calls: [],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 1,
      repeatedRequests: 0,
      messages: 0,
      requestEnds: ['failed:invalid_request uncounted'],
      turnEnds: [],
      keptReplies: 0,
      voidedKeptReplies: 0,
    },
    errors: ['invalid_request'],
    inputsAfterKill: 0,
    state: 'waiting',
    isDetailInAPayload: false,
  });
});

test.each(['refusal', 'output_cap'] as const)(
  'it stores no call of an answer that stopped on %s, across a host kill after the answer is stored',
  async (stop) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start([{ point: 'loop.message.stored', times: 1 }]);

    await first.ready;

    await first.request('addLoopReplies', {
      replies: [
        {
          kind: 'answer',
          answer: {
            type: 'answer',
            stop,
            message: {
              role: 'assistant',
              content: [
                { type: 'text', text: 'I will send the bed notes.' },
                { type: 'call', id: 'toolu_1', name: 'time.now', input: {} },
              ],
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
        },
      ],
    });

    ignoreRejection(
      first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
      'the test kills nixie, which can end the request with no answer',
    );

    await first.waitForArrival('loop.message.stored');
    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await second.kill();

    const allRecords = await ctx.nixie.readRecords();
    const actions = await ctx.nixie.readActions();

    const records = allRecords.filter((record) => record.thread === 'conversation');

    expect({
      facts: collectLoopFacts(records, actions),
      stopReason: records.find((record) => record.kind === 'model.turn_ended')?.payload[
        'stopReason'
      ],
    }).toStrictEqual({
      facts: {
        calls: [],
        strayResults: 0,
        strayInputs: 0,
        missingActions: 0,
        requests: 1,
        repeatedRequests: 0,
        messages: 1,
        requestEnds: [],
        turnEnds: ['finished'],
        keptReplies: 1,
        voidedKeptReplies: 0,
      },
      stopReason: stop,
    });
  },
);
