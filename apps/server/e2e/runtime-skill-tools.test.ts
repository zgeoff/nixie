import { expect, test } from 'bun:test';
import { startE2ENixie } from '@heynixie/server/test-utils';

// The job fires only when a test moves the clock 5 minutes on.
async function setupTest() {
  const nixie = await startE2ENixie({
    skills: [
      {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        body: '# Tides\nRead the clock before the table.',
        tools: ['time.now'],
      },
      {
        name: 'bird-log',
        description: 'Logs a bird sighting.',
        body: '# Birds\nNote the time of each sighting.',
        tools: ['mcp__nixie__time_now'],
      },
    ],
    taskDefinitions: [
      {
        id: 'check-the-tide',
        yaml: [
          'name: Check the tide',
          'brief: Check the tide and report it.',
          'context: continuing',
          'tools:',
          '  - time.now',
          'skills:',
          '  - tide-tables',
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

test("it refuses the conversation's first call of a listed tool with both skills' bodies in name order, and runs the retry", async () => {
  const ctx = await setupTest();

  const child = ctx.nixie.harness.start();

  await child.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { text: 'It is noon.' },
  );

  void child.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_committed' && record.stepKey === 'conversation:1',
  );

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const results = records
    .filter((record) => record.kind === 'tool_result' && record.thread === 'conversation')
    .map((record) => record.payload['outcome']);

  const second = JSON.stringify(
    ctx.nixie.model.requests.filter((request) => request.path === '/v1/messages')[1]?.body
      ?.messages,
  );

  expect(results).toStrictEqual(['error', 'result']);

  expect(second).toMatch(
    /This call did not run\. Read the skills below[\s\S]*skill=\\"bird-log\\"[\s\S]*Note the time of each sighting[\s\S]*skill=\\"tide-tables\\"[\s\S]*Read the clock before the table/u,
  );
});

test("it runs the conversation's first call of a listed tool at once after a skill_read of each skill", async () => {
  const ctx = await setupTest();

  const child = ctx.nixie.harness.start();

  await child.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__skill_read', input: { name: 'tide-tables' } } },
    { toolUse: { name: 'mcp__nixie__skill_read', input: { name: 'bird-log' } } },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { text: 'It is noon.' },
  );

  void child.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_committed' && record.stepKey === 'conversation:1',
  );

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const outcomes = records
    .filter((record) => record.kind === 'tool_result' && record.thread === 'conversation')
    .map((record) => record.payload['outcome']);

  expect(outcomes).toStrictEqual(['result', 'result', 'result']);
});

test('it refuses a job run its first call of a listed tool with the body of the skill its definition lists, runs the retry and the next job run in the same session, and refuses again after the session compacts', async () => {
  const ctx = await setupTest();

  const child = ctx.nixie.harness.start();

  await child.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__task_report', input: { summary: 'High tide at noon.' } } },
    { text: 'Done.' },
  );

  await ctx.nixie.harness.advance(300_000, { settle: true });

  const fired = await ctx.nixie.waitForRecord((record) => record.kind === 'trigger.fired');

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.run_ended' && record.thread === fired.thread,
  );

  const firstEnd = await ctx.nixie.readRecords();

  const firstEndSequence = firstEnd.at(-1)?.sequence ?? 0;

  // the second job run resumes the session the first one kept, and leaves it past the threshold
  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    {
      toolUse: { name: 'mcp__nixie__task_report', input: { summary: 'High tide at half past.' } },
      inputTokens: 190_000,
    },
    { text: 'Done.', inputTokens: 190_000 },
  );

  await ctx.nixie.harness.advance(300_000, { settle: true });

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'task.run_ended' &&
      record.thread === fired.thread &&
      record.sequence > firstEndSequence,
  );

  const secondEnd = await ctx.nixie.readRecords();

  const secondEndSequence = secondEnd.at(-1)?.sequence ?? 0;

  ctx.nixie.model.addReplies(
    { text: '<summary>The tide was high at noon.</summary>' },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { toolUse: { name: 'mcp__nixie__task_report', input: { summary: 'High tide at one.' } } },
    { text: 'Done.' },
  );

  // the run's first step only compacts, and the turn runs in the step after it, which the advance
  // does not wait for
  await ctx.nixie.harness.advance(300_000);

  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'task.run_ended' &&
      record.thread === fired.thread &&
      record.sequence > secondEndSequence,
  );

  await child.kill();

  const records = await ctx.nixie.readRecords();

  const outcomes = records
    .filter((record) => record.kind === 'tool_result' && record.thread === fired.thread)
    .map((record) => record.payload['outcome']);

  const compactions = records.filter(
    (record) =>
      record.kind === 'model.session_opened' &&
      record.thread === fired.thread &&
      record.payload['kind'] === 'compaction',
  );

  const refused = JSON.stringify(
    ctx.nixie.model.requests.filter((request) => request.path === '/v1/messages')[1]?.body
      ?.messages,
  );

  expect(outcomes).toStrictEqual([
    'error',
    'result',
    'result',
    'result',
    'result',
    'error',
    'result',
    'result',
  ]);

  expect(compactions).toHaveLength(1);
  expect(refused).toInclude('Read the clock before the table');
  expect(refused).not.toInclude('Note the time of each sighting');
});
