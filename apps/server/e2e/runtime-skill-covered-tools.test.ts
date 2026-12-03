import { expect, test } from 'bun:test';
import { collectOfferedToolNames, startE2ENixie } from '@heynixie/server/test-utils';
import { waitForCondition } from '@heynixie/testing';

async function setupTest(definition: readonly string[] = []) {
  const nixie = await startE2ENixie({
    isWorkerScripted: true,
    skills: [
      {
        name: 'clock-reading',
        description: 'Reads the clock.',
        body: '# Clock\nSay the time in words.',
        coveredTools: ['time.now', 'task.report'],
      },
    ],
    taskDefinitions: [
      {
        id: 'water-the-tomatoes',
        yaml: [
          'name: Water the tomatoes',
          'brief: Water the tomatoes in the greenhouse and report when done.',
          ...definition,
          'trigger:',
          '  schedule:',
          '    every:',
          '      minutes: 5',
          '',
        ].join('\n'),
        instructions: 'Keep the report to one line.\n',
      },
    ],
  });

  return { nixie };
}

test('it shows the conversation a covering skill on its first call of the tool, runs the next, and shows it no more in later turns', async () => {
  const ctx = await setupTest();

  const child = ctx.nixie.harness.start();

  await child.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__time_now', input: {} },
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      toolUse: { name: 'mcp__nixie__time_now', input: {} },
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      text: 'It is ten.',
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
  );

  void child.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_committed' && record.thread === 'conversation',
  );

  const firstTurn = await ctx.nixie.readRecords();

  const sequenceBefore = firstTurn.at(-1)?.sequence ?? 0;

  ctx.nixie.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__time_now', input: {} },
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      text: 'Still ten.',
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
  );

  void child.request('sendMessage', { thread: 'conversation', text: 'And now?' });

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'task.step_committed' &&
      record.thread === 'conversation' &&
      record.sequence > sequenceBefore,
  );

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const calls = records.filter(
    (record) =>
      record.kind === 'tool_called' &&
      record.thread === 'conversation' &&
      record.payload['tool'] === 'time.now',
  );

  const outcomes = calls.map(
    (call) =>
      records.find(
        (record) =>
          record.kind === 'tool_result' && record.payload['callID'] === call.payload['callID'],
      )?.payload['outcome'],
  );

  const requests = JSON.stringify(ctx.nixie.model.requests.map((request) => request.body));

  expect(outcomes).toStrictEqual(['error', 'result', 'result']);

  expect(requests).toInclude(
    'time.now did not run. The skill clock-reading covers it: follow the instructions below, then call time.now again if it still fits.',
  );

  expect(requests).toInclude('Say the time in words.');
});

test('it runs a covered call at once after skill.read returned the whole skill in the same session', async () => {
  const ctx = await setupTest();

  const child = ctx.nixie.harness.start();

  await child.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__skill_read', input: { name: 'clock-reading' } },
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      toolUse: { name: 'mcp__nixie__time_now', input: {} },
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      text: 'It is ten.',
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
  );

  void child.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_committed' && record.thread === 'conversation',
  );

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const outcomes = records
    .filter((record) => record.kind === 'tool_result' && record.thread === 'conversation')
    .map((record) => record.payload['outcome']);

  expect(outcomes).toStrictEqual(['result', 'result']);
});

test('it shows a job run whose definition lists the covering skill that skill on its first call of the tool', async () => {
  const ctx = await setupTest(['skills:', '  - clock-reading']);

  const child = ctx.nixie.harness.start();

  await child.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__task_report', input: { summary: 'Watered.' } } },
    { toolUse: { name: 'mcp__nixie__task_report', input: { summary: 'Watered.' } } },
    { text: 'Done.' },
  );

  await ctx.nixie.harness.advance(300_000, { settle: true });

  const fired = await ctx.nixie.waitForRecord((record) => record.kind === 'trigger.fired');

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'task_message' &&
      record.payload['kind'] === 'report' &&
      record.payload['from'] === fired.thread,
  );

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const outcomes = records
    .filter((record) => record.kind === 'tool_result' && record.thread === fired.thread)
    .map((record) => record.payload['outcome']);

  const reports = records.filter(
    (record) => record.kind === 'task_message' && record.payload['kind'] === 'report',
  );

  expect([outcomes, reports.length]).toStrictEqual([['error', 'result'], 1]);
});

test("it shows a worker the caller's covering skill on its first call of the tool, though its call named no skill, and once per run", async () => {
  const ctx = await setupTest();

  const child = ctx.nixie.harness.start();

  await child.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.workerModel.addReplies(
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { text: 'It is ten.' },
  );

  ctx.nixie.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__worker_run',
        input: { question: 'What time is it?', tools: ['time.now'] },
      },
    },
    { text: 'It is ten.' },
  );

  void child.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_committed' && record.thread === 'conversation',
  );

  await waitForCondition(async () => {
    const records = await ctx.nixie.readRecords();

    return records.some((record) => record.kind === 'worker.run_ended');
  });

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const calls = records.filter(
    (record) => record.kind === 'tool_called' && record.payload['tool'] === 'time.now',
  );

  const outcomes = calls.map(
    (call) =>
      records.find(
        (record) =>
          record.kind === 'tool_result' && record.payload['callID'] === call.payload['callID'],
      )?.payload['outcome'],
  );

  const started = records.find((record) => record.kind === 'worker.run_started');

  const workerRequest = ctx.nixie.workerModel.requests.find(
    (entry) => entry.path === '/v1/messages',
  );

  expect([
    outcomes,
    started?.payload['tools'],
    JSON.stringify(workerRequest?.body?.system),
  ]).toStrictEqual([
    ['error', 'result', 'result'],
    ['time.now', 'skill.read'],
    expect.toInclude('clock-reading: Reads the clock.'),
  ]);
});
