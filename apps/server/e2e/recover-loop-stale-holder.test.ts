import { expect, test } from 'bun:test';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true });

  const inputSchema = z.object({ messages: z.array(z.json()) });

  return { nixie, inputsSchema: z.array(inputSchema) };
}

test('it drops the answer of a step that lost its lease mid-request, and the step that took the lease ends the request and finishes the turn', async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const nixie = ctx.nixie.harness.start([
    { point: 'renew.after', kind: 'task', workID: 'conversation' },
    { point: 'loop.request.sent', times: 1 },
    { point: 'loop.step.threw', times: 1 },
  ]);

  await nixie.ready;

  await nixie.request('addLoopReplies', {
    replies: [
      {
        kind: 'answer',
        answer: {
          type: 'answer',
          stop: 'end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'The stale step says bed 3 holds beans.' }],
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

  const staleRequest = await nixie.waitForArrival('loop.request.sent');

  await ctx.nixie.harness.advance(20_000);

  const renewal = await nixie.waitForArrival('renew.after', 'conversation');

  await ctx.nixie.harness.advance(60_000);

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'task.step_started' &&
      record.thread === 'conversation' &&
      record.payload['generation'] === 2,
  );

  nixie.release(staleRequest);
  nixie.release(renewal);

  const refused = await nixie.waitForArrival('loop.step.threw');
  const recordsAtRefusal = await ctx.nixie.readRecords();

  nixie.release(refused);

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const readInputs = await nixie.request('readLoopInputs', null);

  const inputs = ctx.inputsSchema.parse(readInputs);

  await nixie.kill();

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const staleStart = records.find((record) => record.kind === 'model.request_started');

  expect({
    staleMessagesAtRefusal: recordsAtRefusal.filter(
      (record) =>
        record.kind === 'model.message' && record.payload['request'] === staleStart?.sequence,
    ).length,
    facts: collectLoopFacts(records, actions),
    generations: records
      .filter((record) => record.kind === 'task.step_started')
      .map((record) => record.payload['generation']),
    staleTextSent: JSON.stringify(inputs).includes('The stale step says'),
  }).toStrictEqual({
    staleMessagesAtRefusal: 0,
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
    generations: [1, 2],
    staleTextSent: false,
  });
});

test('it stores no result of a direct tool that a step was running when it lost its lease, and the step that took the lease settles the call as unknown', async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const nixie = ctx.nixie.harness.start([
    { point: 'renew.after', kind: 'task', workID: 'conversation' },
    { point: 'time.now.running', times: 1 },
    { point: 'loop.step.threw', times: 1 },
  ]);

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

  const staleTool = await nixie.waitForArrival('time.now.running');

  await ctx.nixie.harness.advance(20_000);

  const renewal = await nixie.waitForArrival('renew.after', 'conversation');

  await ctx.nixie.harness.advance(60_000);

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'task.step_started' &&
      record.thread === 'conversation' &&
      record.payload['generation'] === 2,
  );

  nixie.release(staleTool);
  nixie.release(renewal);

  const refused = await nixie.waitForArrival('loop.step.threw');
  const recordsAtRefusal = await ctx.nixie.readRecords();

  nixie.release(refused);

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const readInputs = await nixie.request('readLoopInputs', null);

  const inputs = ctx.inputsSchema.parse(readInputs);

  await nixie.kill();

  const allRecords = await ctx.nixie.readRecords();
  const allActions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const actions = allActions.filter((action) => action.taskID === 'conversation');
  const lastInput = JSON.stringify(inputs.at(-1)?.messages ?? []);
  const staleCall = records.find((record) => record.kind === 'tool_called');

  expect({
    staleResultsAtRefusal: recordsAtRefusal.filter(
      (record) =>
        record.kind === 'tool_result' && record.payload['runID'] === staleCall?.payload['runID'],
    ).length,
    facts: collectLoopFacts(records, actions),
    generations: records
      .filter((record) => record.kind === 'task.step_started')
      .map((record) => record.payload['generation']),
    unknown: lastInput.split('nixie does not know whether it ran').length - 1,
  }).toStrictEqual({
    staleResultsAtRefusal: 0,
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
    generations: [1, 2, 3],
    unknown: 1,
  });
});
