import { expect, test } from 'bun:test';
import { collectOfferedToolNames, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';

async function setupTest(definition: readonly string[] = [], isLoopGuestScripted = false) {
  const nixie = await startE2ENixie({
    isLoopGuestScripted,
    skills: [
      {
        name: 'clock-reading',
        description: 'Reads the clock.',
        body: '# Clock\nSay the time in words.',
        coveredTools: ['time.now', 'task.report'],
      },
      {
        name: 'daily-report',
        description: 'Reports the weather.',
        body: '# Report\nInclude the wind direction.',
        coveredTools: ['task.report'],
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
    },
    {
      toolUse: { name: 'mcp__nixie__time_now', input: {} },
    },
    {
      text: 'It is ten.',
    },
  );

  ignoreRejection(
    child.request('sendMessage', { thread: 'conversation', text: 'What time is it?' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const firstTurn = await ctx.nixie.readRecords();

  const sequenceBefore = firstTurn.at(-1)?.sequence ?? 0;

  ctx.nixie.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__time_now', input: {} },
    },
    {
      text: 'Still ten.',
    },
  );

  ignoreRejection(
    child.request('sendMessage', { thread: 'conversation', text: 'And now?' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'model.turn_ended' &&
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
    'time.now did not run. The skill clock-reading covers it. Follow the instructions below, then call time.now again if it still fits.',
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
    },
    {
      toolUse: { name: 'mcp__nixie__time_now', input: {} },
    },
    {
      text: 'It is ten.',
    },
  );

  ignoreRejection(
    child.request('sendMessage', { thread: 'conversation', text: 'What time is it?' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const outcomes = records
    .filter((record) => record.kind === 'tool_result' && record.thread === 'conversation')
    .map((record) => record.payload['outcome']);

  expect(outcomes).toStrictEqual(['result', 'result']);

  const requests = JSON.stringify(ctx.nixie.model.requests.map((entry) => entry.body));

  expect(requests).toInclude(String.raw`<tool-result source=\"untrusted\"`);
  expect(requests).toInclude('Say the time in words.');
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

test('it shows both calls in one answer their skill across a restart, then runs the retry in the next answer', async () => {
  const ctx = await setupTest([], true);

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };
  const call = { type: 'call' as const, name: 'mcp__nixie__time_now', input: {} };

  const pair = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        source,
        content: [
          { ...call, id: 'toolu_1' },
          { ...call, id: 'toolu_2' },
        ],
      },
      usage,
    },
  };

  const retry = {
    ...pair,
    answer: {
      ...pair.answer,
      message: { ...pair.answer.message, content: [{ ...call, id: 'toolu_3' }] },
    },
  };

  const end = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        source,
        content: [{ type: 'text' as const, text: 'It is noon.' }],
      },
      usage,
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await first.request('arm', { point: 'loop.result.stored', times: 1 });
  await first.request('addLoopReplies', { replies: [pair] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Read the clock twice.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('loop.result.stored');
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [retry, end] });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await second.kill();

  const records = await ctx.nixie.readRecords();

  const outcomes = records
    .filter((record) => record.thread === 'conversation' && record.kind === 'tool_result')
    .map((record) => record.payload['outcome']);

  expect(outcomes).toStrictEqual(['error', 'error', 'result']);
});

test.each(['default', 'none'] as const)(
  'it shows only the skill listed at task start with persona %s',
  async (persona) => {
    const ctx = await setupTest();

    const child = ctx.nixie.harness.start();

    await child.ready;

    await ctx.nixie.waitForQueueCheck();

    const report = {
      name: 'mcp__nixie__task_report',
      input: { summary: 'The sundial reads noon.' },
    };

    ctx.nixie.model.addReplies(
      {
        toolUse: {
          name: 'mcp__nixie__task_start',
          input: {
            name: 'Clock check',
            brief: 'Report the sundial reading.',
            skills: ['clock-reading'],
            persona,
          },
        },
      },
      {
        text: 'Started.',
        when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
      },
      {
        toolUse: report,
        when: (body) => !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
      },
      {
        toolUse: report,
        when: (body) => !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
      },
      {
        text: 'Done.',
        when: (body) => !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
      },
      {
        text: 'The sundial reads noon.',
        when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
      },
    );

    ignoreRejection(
      child.request('sendMessage', {
        thread: 'conversation',
        text: 'Please start a sundial check.',
      }),
      'a failed send never starts the turn that the test waits for',
    );

    const created = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
    );

    await ctx.nixie.waitForRecord(
      (record) =>
        record.kind === 'task_message' &&
        record.payload['kind'] === 'report' &&
        record.payload['from'] === created.payload['taskID'],
    );

    await child.kill();

    const records = await ctx.nixie.readRecords();

    const outcomes = records
      .filter(
        (record) => record.kind === 'tool_result' && record.thread === created.payload['taskID'],
      )
      .map((record) => record.payload['outcome']);

    const requests = JSON.stringify(ctx.nixie.model.requests.map((entry) => entry.body));

    expect(outcomes).toStrictEqual(['error', 'result']);
    expect(requests).toInclude('Say the time in words.');
    expect(requests).not.toInclude('Include the wind direction.');
  },
);

test('it delivers the end of a skill when scrubbing expands its body past the batching target', async () => {
  const nixie = await startE2ENixie({
    isVoiceOff: true,
    extraSecrets: ['connector_credentials:', '  forecast: mistfall'],
    skills: [
      {
        name: 'clock-reading',
        description: 'Checks a clock.',
        body: `${'mistfall '.repeat(2400)}Finish with the date.`,
        coveredTools: ['time.now'],
      },
    ],
  });

  const child = nixie.harness.start();

  await child.ready;

  await nixie.waitForQueueCheck();

  nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { text: 'Noon on the fifth.' },
  );

  ignoreRejection(
    child.request('sendMessage', { thread: 'conversation', text: 'Read the clock.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await child.kill();

  const records = await nixie.readRecords();

  const requests = JSON.stringify(nixie.model.requests.map((entry) => entry.body));

  expect(requests).toInclude(`${'[secret removed] '.repeat(2400)}Finish with the date.`);

  expect(
    records
      .filter((record) => record.kind === 'tool_result' && record.thread === 'conversation')
      .map((record) => record.payload['outcome']),
  ).toStrictEqual(['error', 'result']);
});
