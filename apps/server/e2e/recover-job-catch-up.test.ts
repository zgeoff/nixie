import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { claimFileLock } from '@heynixie/async';
import { getBackupStagingDir } from '@heynixie/backup';
import { createStubRestic } from '@heynixie/backup-job/test-utils';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { backupSetLayout } from '@heynixie/wire/backup';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { run } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';

async function setupTest() {
  const nixie = await startE2ENixie({
    backups: true,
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

  const restic = await createStubRestic(nixie.directory);
  const job = await resolveProgram('backup-job');

  const jobEnv = {
    NIXIE_BACKUP_STAGING_DIR: getBackupStagingDir(nixie.dataDir),
    NIXIE_BACKUP_RESTIC: restic,
    NIXIE_BACKUP_DATA_REPOSITORY: join(nixie.directory, 'repos', 'data'),
    NIXIE_BACKUP_DATA_PASSWORD: 'data-pass',
    NIXIE_BACKUP_KEY_REPOSITORY: join(nixie.directory, 'repos', 'keys'),
    NIXIE_BACKUP_KEY_PASSWORD: 'key-pass',
    STUB_RESTIC_LOG: join(nixie.directory, 'restic-calls.jsonl'),
  };

  return { nixie, job, jobEnv };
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
    settledKind: 'task.run_ended',
  },
  {
    late: 'past half the interval',
    downMs: 710_000,
    fired: [],
    skipped: [{ scheduledFor: ['1970-01-01T00:20:00.000Z', '1970-01-01T00:25:00.000Z'] }],
    runs: 0,
    settledKind: 'trigger.skipped',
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

    // the task opens its run in a later transaction than the fire, so the test waits for the run to
    // end before it moves the clock and kills nixie
    await ctx.nixie.waitForRecord((record) => record.kind === row.settledKind);
    await ctx.nixie.harness.advance(60_000, { settle: true, settleTimeoutMs: 10_000 });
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

test('it stages one catch-up set after downtime, and lets only one job run ship it while another holds the staging lock', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.waitForLogEvent('backup.set_staged');
  await first.kill();

  await run(ctx.job.command, { args: ['run'], cwd: ctx.job.cwd, env: ctx.jobEnv });

  const restarted = ctx.nixie.harness.start();

  await restarted.ready;

  await ctx.nixie.harness.advance(60_000);
  await restarted.waitForLogEvent('backup.set_published');
  await restarted.kill();

  // 3 backup intervals pass while nixie is down
  await ctx.nixie.harness.advance(3 * 3_600_000);

  const catchUp = ctx.nixie.harness.start();

  await catchUp.ready;

  await catchUp.waitForLogEvent('backup.set_staged');
  await catchUp.kill();

  const setsAfterCatchUp = await ctx.nixie.readBackupSets();
  const callsBeforeLock = await Bun.file(ctx.jobEnv.STUB_RESTIC_LOG).text();

  const lockPath = join(ctx.jobEnv.NIXIE_BACKUP_STAGING_DIR, backupSetLayout.jobLock);
  const lock = claimFileLock(lockPath, 'exclusive');

  invariant(lock);

  const whileLocked = await run(ctx.job.command, {
    args: ['run'],
    cwd: ctx.job.cwd,
    env: ctx.jobEnv,
  });

  const callsWhileLocked = await Bun.file(ctx.jobEnv.STUB_RESTIC_LOG).text();

  lock.release();

  const afterRelease = await run(ctx.job.command, {
    args: ['run'],
    cwd: ctx.job.cwd,
    env: ctx.jobEnv,
  });

  expect(setsAfterCatchUp.map((set) => set.sequence)).toStrictEqual([1, 2]);
  expect(whileLocked.exitCode).toBe(0);
  expect(whileLocked.stdout).toInclude('backup.pass_locked');
  expect(callsWhileLocked).toBe(callsBeforeLock);
  expect(afterRelease.exitCode).toBe(0);
  expect(afterRelease.stdout).toInclude('"sequence":2');
});
