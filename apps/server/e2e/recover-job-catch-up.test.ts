import { expect, test } from 'bun:test';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';

async function setupTest() {
  const nixie = await startE2ENixie({
    taskDefinitions: [
      {
        id: 'water-the-tomatoes',
        yaml: [
          'name: Water the tomatoes',
          'brief: Water the tomatoes in the greenhouse and report when done.',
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

// nixie starts at 00:16:40 on the harness clock, so the schedule's slots fall at 00:20 and 00:25
// while it is down. A slot that is more than 60 s late is a catch-up, and one that is more than half
// the 5-minute interval late is skipped.
test.each([
  {
    late: 'within half the interval',
    downMs: 590_000,
    fired: [{ scheduledFor: '1970-01-01T00:25:00.000Z', isCatchUp: true, skippedCount: 1 }],
    skipped: [],
    runs: 1,
  },
  {
    late: 'past half the interval',
    downMs: 710_000,
    fired: [],
    skipped: [{ scheduledFor: ['1970-01-01T00:20:00.000Z', '1970-01-01T00:25:00.000Z'] }],
    runs: 0,
  },
])(
  'it handles the slots that fell due while nixie was down once when the newest is $late',
  async (row) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start();

    await first.ready;

    await ctx.nixie.waitForQueueCheck();
    await first.kill();
    await ctx.nixie.harness.advance(row.downMs);

    ctx.nixie.model.addReplies(
      {
        toolUse: {
          name: 'mcp__nixie__task_report',
          input: { summary: 'The tomatoes are watered.' },
        },
      },
      { text: 'Done.' },
    );

    const second = ctx.nixie.harness.start();

    await second.ready;

    await ctx.nixie.waitForRecord(
      (record) => record.kind === 'trigger.fired' || record.kind === 'trigger.skipped',
    );

    await ctx.nixie.harness.advance(60_000);
    await second.kill();

    const records = await ctx.nixie.readRecords();
    const oracle = await runOracle(ctx.nixie);

    expect(
      records
        .filter((record) => record.kind === 'trigger.fired')
        .map((record) => ({
          scheduledFor: record.payload['scheduledFor'],
          isCatchUp: record.payload['isCatchUp'],
          skippedCount: record.payload['skippedCount'],
        })),
    ).toStrictEqual([...row.fired]);

    expect(
      records
        .filter((record) => record.kind === 'trigger.skipped')
        .map((record) => ({ scheduledFor: record.payload['scheduledFor'] })),
    ).toStrictEqual([...row.skipped]);

    expect(records.filter((record) => record.kind === 'task.run_opened')).toHaveLength(row.runs);

    expect(oracle).toStrictEqual({
      repeatedStepKeys: [],
      repeatedActions: [],
      strayCalls: [],
      strayReplies: [],
      heldLeases: [],
      unreadyTasks: [],
      changedEndStates: [],
      projectionDrift: [],
    });
  },
);

test('it skips the next slot while the catch-up run is still open, and opens no second task run', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await first.kill();
  await ctx.nixie.harness.advance(590_000);

  const heldReply = Promise.withResolvers<void>();

  ctx.nixie.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__task_report', input: { summary: 'The tomatoes are watered.' } },
      gate: heldReply.promise,
    },
    { text: 'Done.' },
  );

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.waitForRecord((record) => record.kind === 'trigger.fired');
  await ctx.nixie.waitForModelCalls(1);
  await ctx.nixie.harness.advance(300_000);

  const skipped = await ctx.nixie.waitForRecord((record) => record.kind === 'trigger.skipped');

  heldReply.resolve();

  await ctx.nixie.waitForRecord((record) => record.kind === 'task_message');
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(skipped.payload['reason']).toBe('still_running');
  expect(records.filter((record) => record.kind === 'trigger.fired')).toHaveLength(1);
  expect(records.filter((record) => record.kind === 'task.run_opened')).toHaveLength(1);

  expect(oracle).toStrictEqual({
    repeatedStepKeys: [],
    repeatedActions: [],
    strayCalls: [],
    strayReplies: [],
    heldLeases: [],
    unreadyTasks: [],
    changedEndStates: [],
    projectionDrift: [],
  });
});
