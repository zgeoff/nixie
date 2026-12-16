import { expect, onTestFinished, test } from 'bun:test';
import { appendFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimFileLock } from '@heynixie/async';
import {
  backupReceiptSchema,
  formatBackupFile,
  getBackupSetDir,
  parseBackupFile,
  restoreCheckLayout,
} from '@heynixie/wire/backup';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { localFetchFiles } from './fetch/local-fetch-files';
import { localJobFiles } from './local-job-files';
import { buildResticClient } from './restic/build-restic-client';
import { runJobPass } from './run-job-pass';
import { startRestic } from './start-restic';
import { buildStubNixieCleanup } from './test-utils/build-stub-nixie-cleanup';
import { createStagedSet } from './test-utils/create-staged-set';
import { createStubRestic } from './test-utils/create-stub-restic';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-job-pass-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const restic = await createStubRestic(directory);

  const calls = join(directory, 'restic-calls.jsonl');

  const config = {
    stagingDir: join(directory, 'backup'),
    restic,
    backendEnv: { STUB_RESTIC_LOG: calls },
    retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
  };

  const dataRepository = join(directory, 'repos', 'data');
  const keyRepository = join(directory, 'repos', 'keys');

  const repos = {
    data: buildResticClient(
      { ...config, startRestic },
      { repository: dataRepository, password: 'data-pass' },
      'data',
    ),
    keys: buildResticClient(
      { ...config, startRestic },
      { repository: keyRepository, password: 'key-pass' },
      'key',
    ),
  };

  // the clock of each pass, which a test moves
  const clock = createFakeClock({ startMs: 1_798_761_700_000 });

  return { config, repos, calls, dataRepository, keyRepository, clock, now: () => clock.now() };
}

test('it publishes a complete set to both repos, writes a published receipt, and removes the copies', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;
  const directory = getBackupSetDir(ctx.config.stagingDir, 1);

  const names = await readdir(directory);
  const text = await Bun.file(join(directory, 'receipt.json')).text();

  const written = parseBackupFile(text, backupReceiptSchema);

  const dataSnapshots = await readdir(join(ctx.dataRepository, 'snapshots'));
  const keySnapshots = await readdir(join(ctx.keyRepository, 'snapshots'));

  expect(receipts).toStrictEqual([
    {
      format: 1,
      sequence: 1,
      writtenAt: expect.any(Number),
      status: 'published',
      dataSnapshotID: expect.stringMatching(/^[0-9a-f]{64}$/u),
      keySnapshotID: expect.stringMatching(/^[0-9a-f]{64}$/u),
      removedKeySnapshotIDs: [],
      prune: 'passed',
      check: 'passed',
      failure: null,
    },
  ]);

  const [receipt] = receipts;

  invariant(receipt, 'the pass publishes the one staged set');

  expect(written).toStrictEqual({ value: receipt });
  expect(names).toIncludeSameMembers(['manifest.json', 'complete', 'receipt.json']);
  expect(dataSnapshots).toStrictEqual([`${receipt.dataSnapshotID ?? ''}.json`]);
  expect(keySnapshots).toStrictEqual([`${receipt.keySnapshotID ?? ''}.json`]);
});

test('it ships no set that lacks its marker, and runs no restic', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: false,
  });

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;

  const names = await readdir(getBackupSetDir(ctx.config.stagingDir, 1));
  const calls = await Bun.file(ctx.calls).exists();

  expect(receipts).toStrictEqual([]);
  expect(names).toIncludeSameMembers(['nixie.db', 'keys.db']);
  expect(calls).toBeFalse();
});

test('it keeps the newest key snapshot alone and prunes the blob of every older one, while the data repo keeps both', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 2,
    kind: 'forget',
    isComplete: true,
  });

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;

  const firstText = await Bun.file(
    join(getBackupSetDir(ctx.config.stagingDir, 1), 'receipt.json'),
  ).text();

  const first = parseBackupFile(firstText, backupReceiptSchema);

  const keySnapshots = await readdir(join(ctx.keyRepository, 'snapshots'));
  const keyBlobs = await readdir(join(ctx.keyRepository, 'blobs'));
  const dataSnapshots = await readdir(join(ctx.dataRepository, 'snapshots'));

  invariant('value' in first, 'the first set has a receipt the job wrote');

  expect(receipts).toMatchObject([
    {
      sequence: 2,
      status: 'published',
      removedKeySnapshotIDs: [first.value.keySnapshotID],
      prune: 'passed',
      check: 'passed',
    },
  ]);

  expect(keySnapshots).toStrictEqual([`${receipts[0]?.keySnapshotID ?? ''}.json`]);
  expect(keyBlobs).toHaveLength(1);
  expect(dataSnapshots).toHaveLength(2);
});

test('it ships sets in sequence order', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 2,
    kind: 'forget',
    isComplete: true,
  });

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;

  const calls = await Bun.file(ctx.calls).text();

  const tags = calls
    .split('\n')
    .filter((line) => line.includes('"backup"'))
    .map((line) => /set-(?<set>\d+)/u.exec(line)?.groups?.['set']);

  expect(receipts.map((receipt) => receipt.sequence)).toStrictEqual([1, 2]);
  expect(tags).toStrictEqual(['1', '1', '2', '2']);
});

test('it writes a failed receipt for a copy that does not match its checksum, and uploads nothing', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  await appendFile(join(getBackupSetDir(ctx.config.stagingDir, 1), 'keys.db'), 'a changed byte');

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;

  const calls = await Bun.file(ctx.calls).exists();

  expect(receipts).toStrictEqual([
    {
      format: 1,
      sequence: 1,
      writtenAt: expect.any(Number),
      status: 'failed',
      dataSnapshotID: null,
      keySnapshotID: null,
      removedKeySnapshotIDs: [],
      prune: 'not-run',
      check: 'not-run',
      failure: 'the keys.db copy of set 1 does not match the checksum its manifest records',
    },
  ]);

  expect(calls).toBeFalse();
});

test('it stops the pass and leaves the set with no receipt when its manifest cannot be read', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  const files = {
    ...localJobFiles,
    readText: () => Promise.reject(new Error('EIO: i/o error, read')),
  };

  const settled = await Promise.allSettled([
    runJobPass(ctx.config, ctx.repos, files, { now: ctx.now }),
  ]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        message: 'EIO: i/o error, read',
      },
    },
  ]);

  const names = await readdir(getBackupSetDir(ctx.config.stagingDir, 1));
  const calls = await Bun.file(ctx.calls).exists();

  expect(names).toIncludeSameMembers(['nixie.db', 'keys.db', 'manifest.json', 'complete']);
  expect(calls).toBeFalse();
});

test('it writes a failed receipt that names a failed prune, and runs no check after it', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'forget',
    isComplete: true,
  });

  const repos = {
    data: ctx.repos.data,
    keys: buildResticClient(
      { restic: ctx.config.restic, backendEnv: { STUB_RESTIC_FAIL: 'prune' }, startRestic },
      { repository: ctx.keyRepository, password: 'key-pass' },
      'key',
    ),
  };

  const pass = await runJobPass(ctx.config, repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;

  expect(receipts).toMatchObject([
    {
      sequence: 1,
      status: 'failed',
      dataSnapshotID: expect.stringMatching(/^[0-9a-f]{64}$/u),
      keySnapshotID: expect.stringMatching(/^[0-9a-f]{64}$/u),
      prune: 'failed',
      check: 'not-run',
      failure: 'restic prune in the key repo exited 1: Fatal: the stub fails prune',
    },
  ]);
});

test('it finishes a set as published when nixie removes the set once its receipt is in place', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 2,
    kind: 'scheduled',
    isComplete: true,
  });

  const pass = await runJobPass(ctx.config, ctx.repos, buildStubNixieCleanup(localJobFiles), {
    now: ctx.now,
  });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;

  const staging = await readdir(ctx.config.stagingDir);

  expect(receipts).toMatchObject([
    { sequence: 1, status: 'published' },
    { sequence: 2, status: 'published' },
  ]);

  expect(staging).toStrictEqual(['job.lock']);
});

test('it ships nothing and runs no restic while another pass holds the staging lock', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  await Bun.write(join(ctx.config.stagingDir, 'job.lock'), '');

  const held = claimFileLock(join(ctx.config.stagingDir, 'job.lock'), 'exclusive');

  onTestFinished(() => held?.release());

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });
  const names = await readdir(getBackupSetDir(ctx.config.stagingDir, 1));
  const calls = await Bun.file(ctx.calls).exists();

  expect(held).not.toBeNull();
  expect(pass).toStrictEqual({ status: 'locked' });
  expect(names).toIncludeSameMembers(['nixie.db', 'keys.db', 'manifest.json', 'complete']);
  expect(calls).toBeFalse();
});

test('it publishes a set once when 2 passes overlap, and the key repo keeps that snapshot', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  const passes = await Promise.all([
    runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now }),
    runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now }),
  ]);

  const keySnapshots = await readdir(join(ctx.keyRepository, 'snapshots'));

  const published = passes.flatMap((pass) => (pass.status === 'ran' ? pass.receipts : []));

  expect(passes.map((pass) => pass.status).toSorted()).toStrictEqual(['locked', 'ran']);
  expect(published).toMatchObject([{ sequence: 1, status: 'published' }]);
  expect(keySnapshots).toStrictEqual([`${published[0]?.keySnapshotID ?? ''}.json`]);
});

test('it ships nothing when the staging folder does not exist yet', async () => {
  const ctx = await setupTest();
  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  expect(pass).toStrictEqual({ status: 'ran', receipts: [], restoreCheck: null });
});

test('it leaves a set that holds its receipt alone', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const receipts = pass.receipts;

  expect(receipts).toStrictEqual([]);
});

test('it leaves a set that started before a finished erasure unpublished, and ships the set after it', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 2,
    kind: 'forget',
    isComplete: true,
  });

  await writeFile(
    join(ctx.config.stagingDir, 'floor.json'),
    formatBackupFile({ format: 1, sequence: 1 }),
  );

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const withdrawnNames = await readdir(getBackupSetDir(ctx.config.stagingDir, 1));

  expect(pass.receipts.map((receipt) => [receipt.sequence, receipt.status])).toStrictEqual([
    [2, 'published'],
  ]);

  expect(withdrawnNames).toIncludeSameMembers(['nixie.db', 'keys.db', 'manifest.json', 'complete']);
});

test('it publishes nothing of a set that a finished erasure withdraws while its keys copy', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  const files = {
    ...localJobFiles,
    readFileSHA256: async (path: string) => {
      await writeFile(
        join(ctx.config.stagingDir, 'floor.json'),
        formatBackupFile({ format: 1, sequence: 1 }),
      );

      return localJobFiles.readFileSHA256(path);
    },
  };

  const pass = await runJobPass(ctx.config, ctx.repos, files, { now: ctx.now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  const keySnapshots = await readdir(join(ctx.keyRepository, 'snapshots'));
  const dataSnapshots = await readdir(join(ctx.dataRepository, 'snapshots'));
  const setNames = await readdir(getBackupSetDir(ctx.config.stagingDir, 1));

  expect(pass.receipts).toStrictEqual([]);
  expect(keySnapshots).toStrictEqual([]);
  expect(dataSnapshots).toStrictEqual([]);
  expect(setNames).toIncludeSameMembers(['nixie.db', 'keys.db', 'manifest.json', 'complete']);
});

test('it publishes a staged set, then fetches the copies that a restore check asked for', async () => {
  const ctx = await setupTest();

  await createStagedSet({
    stagingDir: ctx.config.stagingDir,
    sequence: 1,
    kind: 'scheduled',
    isComplete: true,
  });

  const checkDir = join(ctx.config.stagingDir, restoreCheckLayout.directory);

  await mkdir(checkDir, { recursive: true });

  await writeFile(
    join(checkDir, restoreCheckLayout.request),
    formatBackupFile({ format: 1, requestedAt: 1_798_761_600_000 }),
  );

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, {
    now: ctx.now,
    fetchFiles: localFetchFiles,
  });

  const copies = await readdir(
    join(ctx.config.stagingDir, restoreCheckLayout.fetchDirectory, restoreCheckLayout.copies),
  );

  expect(pass).toMatchObject({
    status: 'ran',
    receipts: [{ sequence: 1, status: 'published' }],
    restoreCheck: { status: 'fetched', step: null },
  });

  expect(copies.toSorted()).toStrictEqual(['fetched-pair.json', 'keys.db', 'nixie.db']);
});

test('it fetches no copies for a restore check while another pass holds the lock', async () => {
  const ctx = await setupTest();

  const checkDir = join(ctx.config.stagingDir, restoreCheckLayout.directory);

  await mkdir(checkDir, { recursive: true });

  await writeFile(
    join(checkDir, restoreCheckLayout.request),
    formatBackupFile({ format: 1, requestedAt: 1_798_761_600_000 }),
  );

  const lockPath = join(ctx.config.stagingDir, 'job.lock');

  await writeFile(lockPath, '');

  const lock = claimFileLock(lockPath, 'exclusive');

  onTestFinished(() => lock?.release());

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, {
    now: ctx.now,
    fetchFiles: localFetchFiles,
  });

  const names = await readdir(checkDir);

  expect(pass).toStrictEqual({ status: 'locked' });
  expect(names).toStrictEqual([restoreCheckLayout.request]);
});

test('it stamps each receipt and the restore check outcome with the time of its own read of the clock', async () => {
  const ctx = await setupTest();

  for (const sequence of [1, 2]) {
    await createStagedSet({
      stagingDir: ctx.config.stagingDir,
      sequence,
      kind: 'scheduled',
      isComplete: true,
    });
  }

  const checkDir = join(ctx.config.stagingDir, restoreCheckLayout.directory);

  await mkdir(checkDir, { recursive: true });

  await writeFile(
    join(checkDir, restoreCheckLayout.request),
    formatBackupFile({ format: 1, requestedAt: 1_798_761_600_000 }),
  );

  // each read of the clock finds it a minute later than the read before
  const now = () => {
    ctx.clock.advance(60_000);

    return ctx.clock.now();
  };

  const pass = await runJobPass(ctx.config, ctx.repos, localJobFiles, {
    now,
    fetchFiles: localFetchFiles,
  });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  expect({
    receipts: pass.receipts.map((receipt) => receipt.writtenAt),
    restoreCheck: pass.restoreCheck?.writtenAt,
  }).toStrictEqual({
    receipts: [1_798_761_760_000, 1_798_761_820_000],
    restoreCheck: 1_798_761_940_000,
  });
});

test('it stamps a failed receipt with the time of its own read of the clock', async () => {
  const ctx = await setupTest();

  for (const sequence of [1, 2]) {
    await createStagedSet({
      stagingDir: ctx.config.stagingDir,
      sequence,
      kind: 'scheduled',
      isComplete: true,
    });
  }

  const repos = {
    data: ctx.repos.data,
    keys: buildResticClient(
      { restic: ctx.config.restic, backendEnv: { STUB_RESTIC_FAIL: 'backup' }, startRestic },
      { repository: ctx.keyRepository, password: 'key-pass' },
      'key',
    ),
  };

  const now = () => {
    ctx.clock.advance(60_000);

    return ctx.clock.now();
  };

  const pass = await runJobPass(ctx.config, repos, localJobFiles, { now });

  invariant(pass.status === 'ran', 'no other pass holds the staging lock');

  expect(
    pass.receipts.map((receipt) => [receipt.sequence, receipt.status, receipt.writtenAt]),
  ).toStrictEqual([
    [1, 'failed', 1_798_761_760_000],
    [2, 'failed', 1_798_761_820_000],
  ]);
});
