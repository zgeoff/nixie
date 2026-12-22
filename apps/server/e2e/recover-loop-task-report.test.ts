import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectLoopFacts, startE2ENixie, writeLoopGuestBundle } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-loop-report-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const bundle = await writeLoopGuestBundle(directory);
  const nixie = await startE2ENixie({ loopBundle: bundle.NIXIE_TEST_LOOP_BUNDLE });

  // The conversation starts a task, the task reports in its first round and writes text in its
  // next request, and the report wakes the conversation. A started task's prompt names the task,
  // and the conversation's names none. The model holds the report's answer until the gate opens.
  const addReplies = (gate: Promise<void>) => {
    nixie.model.addReplies(
      {
        toolUse: {
          name: 'task.start',
          input: { name: 'Seed order', brief: 'Draft the seed order for the spring beds.' },
        },
        when: (body) => !JSON.stringify(body.system ?? '').includes('a task working for'),
      },
      {
        text: 'Passed to the Seed order task.',
        when: (body) => !JSON.stringify(body.system ?? '').includes('a task working for'),
      },
      {
        toolUse: { name: 'task.report', input: { summary: 'The seed order is drafted.' } },
        when: (body) => JSON.stringify(body.system ?? '').includes('a task working for'),
        gate,
      },
      {
        text: 'Reported.',
        when: (body) => JSON.stringify(body.system ?? '').includes('a task working for'),
      },
      {
        text: 'The seed order is drafted.',
        when: (body) => !JSON.stringify(body.system ?? '').includes('a task working for'),
      },
    );
  };

  return { nixie, addReplies };
}

test('it ends a started task run on the loop step reported at the step that ends its turn, and closes the task', async () => {
  const ctx = await setupTest();

  const server = ctx.nixie.harness.start();

  await server.ready;

  ctx.addReplies(Promise.resolve());

  await server.request('sendMessage', { thread: 'conversation', text: 'Draft the seed order.' });

  const closed = await ctx.nixie.waitForRecord((record) => record.kind === 'task.closed');

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > closed.sequence,
  );

  const records = await ctx.nixie.readRecords();

  const task = records.filter((record) => record.thread === closed.thread);

  expect({
    facts: collectLoopFacts(task, []),
    runs: task
      .filter((record) => record.kind === 'task.run_opened')
      .map((record) => record.payload['origin']),
    ends: task
      .filter((record) => record.kind === 'task.run_ended')
      .map((record) => [record.payload['cause'], record.payload['endedBy']]),
    turnEndStep: task.find(
      (record) =>
        record.kind === 'task.step_committed' && record.payload['nextState'] === 'waiting',
    )?.stepKey,
    reports: records
      .filter((record) => record.kind === 'task_message' && record.payload['kind'] === 'report')
      .map((record) => record.payload['to']),
    requests: ctx.nixie.model.requests.length,
  }).toStrictEqual({
    facts: {
      calls: [
        {
          callKey: expect.any(String),
          tool: 'task.report',
          outcomes: ['result'],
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
      keptReplies: 1,
      voidedKeptReplies: 0,
    },
    runs: [{ kind: 'start', sequence: expect.any(Number) }],
    ends: [['reported', `step:${closed.thread ?? ''}:2`]],
    turnEndStep: `${closed.thread ?? ''}:2`,
    reports: ['conversation'],
    requests: 5,
  });
});

test('it goes on with the turn of a started task on the loop step after a host kill between its report and its step commit, and ends its task run once', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();

  const held = Promise.withResolvers<void>();

  ctx.addReplies(held.promise);

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Draft the seed order.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const created = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
  );

  const taskID = String(created.payload['taskID']);

  await first.request('arm', { point: 'loop.round.settled', times: 1, workID: taskID });

  held.resolve();

  await first.waitForArrival('loop.round.settled');
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'task.closed' && record.thread === taskID,
  );

  await second.kill();

  const records = await ctx.nixie.readRecords();

  const task = records.filter((record) => record.thread === taskID);

  expect({
    facts: collectLoopFacts(task, []),
    runs: task
      .filter((record) => record.kind === 'task.run_opened')
      .map((record) => record.payload['origin']),
    ends: task
      .filter((record) => record.kind === 'task.run_ended')
      .map((record) => record.payload['cause']),
    reports: records.filter(
      (record) => record.kind === 'task_message' && record.payload['kind'] === 'report',
    ).length,
  }).toStrictEqual({
    facts: {
      calls: [
        {
          callKey: expect.any(String),
          tool: 'task.report',
          outcomes: ['result'],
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
      keptReplies: 1,
      voidedKeptReplies: 0,
    },
    runs: [{ kind: 'start', sequence: expect.any(Number) }],
    ends: ['reported'],
    reports: 1,
  });
});
