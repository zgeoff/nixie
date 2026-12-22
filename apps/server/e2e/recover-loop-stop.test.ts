import { expect, test } from 'bun:test';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true });

  return { nixie };
}

test('it stores nothing after a stop mid-request, stops the guest before the held step goes on, and ends the open request as interrupted after a restart', async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };
  const nixie = ctx.nixie.harness.start([{ point: 'loop.request.sent', times: 1 }]);

  await nixie.ready;

  await nixie.request('addLoopReplies', {
    replies: [
      {
        kind: 'answer',
        when: 'on_abort',
        answer: {
          type: 'answer',
          stop: 'end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'The stopped step says bed 3 holds beans.' }],
            source,
          },
          usage,
        },
      },
      {
        kind: 'answer',
        answer: {
          type: 'answer',
          stop: 'end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
            source,
          },
          usage,
        },
      },
    ],
  });

  ignoreRejection(
    nixie.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' }),
    'a failed send never starts the turn that the test waits for',
  );

  const sent = await nixie.waitForArrival('loop.request.sent');
  const guestsAtSend = await nixie.request('countLoopGuests', null);
  const stopped = await nixie.request('controlTask', { taskID: 'conversation', control: 'stop' });

  const guestsAtStop = await waitFor(async () => {
    const live = await nixie.request('countLoopGuests', null);

    expect(live).toBe(0);

    return live;
  });

  nixie.release(sent);

  await ctx.nixie.harness.advance(10_000, { settle: true, settleTimeoutMs: 10_000 });

  const recordsAtStop = await ctx.nixie.readRecords();

  await nixie.request('controlTask', { taskID: 'conversation', control: 'restart' });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await nixie.kill();

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const threadAtStop = recordsAtStop.filter((record) => record.thread === 'conversation');

  expect({
    guests: [guestsAtSend, guestsAtStop],
    afterStop: threadAtStop
      .filter((record) => record.sequence > Number(stopped))
      .map((record) => record.kind),
    factsAtStop: collectLoopFacts(threadAtStop, actions).requests,
    endsAtStop: collectLoopFacts(threadAtStop, actions).requestEnds,
    facts: collectLoopFacts(records, actions),
  }).toStrictEqual({
    guests: [1, 0],
    afterStop: [],
    factsAtStop: 1,
    endsAtStop: [],
    facts: {
      calls: [],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 2,
      repeatedRequests: 1,
      messages: 1,
      requestEnds: ['interrupted uncounted'],
      turnEnds: ['finished'],
      keptReplies: 1,
      voidedKeptReplies: 0,
    },
  });
});

test('it stores nothing after a stop while a tool runs, has no guest alive at the stop since the host stopped it as the answer ended the request, and settles the call as unknown after a restart', async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };
  const nixie = ctx.nixie.harness.start([{ point: 'time.now.running', times: 1 }]);

  await nixie.ready;

  await nixie.request('addLoopReplies', {
    replies: [
      {
        kind: 'answer',
        answer: {
          type: 'answer',
          stop: 'calls',
          message: {
            role: 'assistant',
            content: [
              { type: 'text', text: 'I will read the clock.' },
              { type: 'call', id: 'toolu_1', name: 'time.now', input: {} },
            ],
            source,
          },
          usage,
        },
      },
      {
        kind: 'answer',
        answer: {
          type: 'answer',
          stop: 'end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'I could not read the clock.' }],
            source,
          },
          usage,
        },
      },
    ],
  });

  ignoreRejection(
    nixie.request('sendMessage', { thread: 'conversation', text: 'What time is it?' }),
    'a failed send never starts the turn that the test waits for',
  );

  const running = await nixie.waitForArrival('time.now.running');
  const stopped = await nixie.request('controlTask', { taskID: 'conversation', control: 'stop' });
  const liveGuests = await nixie.request('countLoopGuests', null);

  nixie.release(running);

  await ctx.nixie.harness.advance(10_000, { settle: true, settleTimeoutMs: 10_000 });

  const recordsAtStop = await ctx.nixie.readRecords();

  await nixie.request('controlTask', { taskID: 'conversation', control: 'restart' });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const readInputs = await nixie.request('readLoopInputs', null);

  await nixie.kill();

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const threadAtStop = recordsAtStop.filter((record) => record.thread === 'conversation');
  const inputSchema = z.object({ messages: z.array(z.json()) });
  const inputs = z.array(inputSchema).parse(readInputs);
  const lastInput = JSON.stringify(inputs.at(-1)?.messages ?? []);

  expect({
    liveGuests,
    afterStop: threadAtStop
      .filter((record) => record.sequence > Number(stopped))
      .map((record) => record.kind),
    facts: collectLoopFacts(records, actions),
    unknown: lastInput.split('nixie does not know whether it ran').length - 1,
  }).toStrictEqual({
    liveGuests: 0,
    afterStop: [],
    facts: {
      calls: [
        {
          callKey: expect.any(String),
          tool: 'time.now',
          outcomes: ['error'],
          inputs: 1,
          actions: [null],
        },
      ],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 2,
      repeatedRequests: 0,
      messages: 2,
      requestEnds: [],
      turnEnds: ['finished'],
      keptReplies: 2,
      voidedKeptReplies: 0,
    },
    unknown: 1,
  });
});
