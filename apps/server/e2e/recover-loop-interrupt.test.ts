import { expect, test } from 'bun:test';
import { serializeInput } from '@heynixie/models';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true });

  const inputSchema = z.object({ messages: z.array(z.json()) });

  return { nixie, inputsSchema: z.array(inputSchema) };
}

test("it ends an interrupted request as aborted and the turn as interrupted under the step's own lease, then starts the next message's turn from the stored transcript", async () => {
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
            content: [{ type: 'text', text: 'The cut answer says bed 3 holds beans.' }],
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
            content: [{ type: 'text', text: 'Bed 4 holds leeks.' }],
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

  await nixie.request('controlTask', { taskID: 'conversation', control: 'interrupt' });

  nixie.release(sent);

  const interrupted = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const tasksAfterCut = await ctx.nixie.readTasks();

  ignoreRejection(
    nixie.request('sendMessage', { thread: 'conversation', text: 'And bed 4?' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > interrupted.sequence,
  );

  const readInputs = await nixie.request('readLoopInputs', null);

  await nixie.kill();

  const inputs = ctx.inputsSchema.parse(readInputs);

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const cutPrefix = serializeInput(inputs.at(0)?.messages ?? []).slice(0, -1);
  const cut = records.find((record) => record.kind === 'task.interrupted');
  const firstCommit = records.find((record) => record.kind === 'task.step_committed');

  expect({
    facts: collectLoopFacts(records, actions),
    afterCut: records
      .filter(
        (record) =>
          record.sequence > Number(cut?.sequence) &&
          record.sequence <= Number(firstCommit?.sequence),
      )
      .map((record) => [record.kind, record.payload['outcome'] ?? null]),
    generations: records
      .filter((record) => record.kind === 'task.step_started')
      .map((record) => record.payload['generation']),
    stateAfterCut: tasksAfterCut.find((task) => task.id === 'conversation')?.state,
    nextStartsWithCut: serializeInput(inputs.at(1)?.messages ?? []).startsWith(cutPrefix),
    cutTextSent: JSON.stringify(inputs).includes('The cut answer says'),
  }).toStrictEqual({
    facts: {
      calls: [],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 2,
      repeatedRequests: 0,
      messages: 1,
      requestEnds: ['aborted'],
      turnEnds: ['interrupted', 'finished'],
      keptReplies: 1,
      voidedKeptReplies: 0,
    },
    afterCut: [
      ['model.request_ended', 'aborted'],
      ['model.turn_ended', 'interrupted'],
      ['task.step_committed', null],
    ],
    generations: [1, 2],
    stateAfterCut: 'waiting',
    nextStartsWithCut: true,
    cutTextSent: false,
  });
});

test("it ends the turn as finished when an interrupt lands after the model's last message is stored", async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie.harness.start([{ point: 'loop.message.stored', times: 1 }]);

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
            content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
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
    nixie.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' }),
    'a failed send never starts the turn that the test waits for',
  );

  const stored = await nixie.waitForArrival('loop.message.stored');

  const interrupted = await nixie.request('controlTask', {
    taskID: 'conversation',
    control: 'interrupt',
  });

  nixie.release(stored);

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await nixie.kill();

  const allRecords = await ctx.nixie.readRecords();
  const actions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const turnEnd = records.find((record) => record.kind === 'model.turn_ended');

  expect({
    control: allRecords
      .filter((record) => record.sequence === interrupted)
      .map((record) => [record.kind, record.sequence < Number(turnEnd?.sequence)]),
    facts: collectLoopFacts(records, actions),
  }).toStrictEqual({
    control: [['task.interrupted', true]],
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
  });
});
