import { expect, test } from 'bun:test';
import { cp, mkdir, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { startDatabase } from '@heynixie/db/database';
import { getBackupMarkerPath, getRestoreMarkerPath } from '@heynixie/log/storage';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import type { HoldSource } from '@heynixie/tasks/task';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { readPendingDeliveries } from '../runtime/read-pending-deliveries';
import {
  readTestFolderDigests,
  seedTestExtraRecordKey,
  seedTestLostMemoryTable,
  seedTestLostReminderVersion,
  seedTestLostTriggerDefinition,
  seedTestLostTriggerKey,
  seedTestRearmedDefinition,
  seedTestSwappedRecordKey,
  startTestSource,
} from '../test-utils';
import type { SourceFingerprint } from '../types';
import { createWorkingCopy } from './create-working-copy';
import { readSourceFingerprint } from './read-source-fingerprint';

async function setupTest() {
  const source = await startTestSource();

  return {
    source,
    createWorkingCopy: async (
      options: {
        keyFile?: string;
        sourceDir?: string;
        dataDir?: string;
        expectedSource?: SourceFingerprint;
        holdSources?: readonly HoldSource[];
      } = {},
    ) => {
      const fingerprint = options.expectedSource ?? source.readFingerprint();

      return createWorkingCopy({
        sourceDir: options.sourceDir ?? source.sourceDir,
        dataDir: options.dataDir ?? source.dataDir,
        keyFile: options.keyFile ?? source.keyFile,
        expectedSource: await fingerprint,
        holdSources: options.holdSources ?? [],
      });
    },
    readPendingDeliveries: async () => {
      const db = startDatabase(join(source.dataDir, 'nixie.db'));

      try {
        return await readPendingDeliveries(db);
      } finally {
        await db.destroy();
      }
    },
  };
}

test('it takes over the pending one-time reminder under v1 key and leaves the fired one', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const fired = await ctx.source.setReminder('Feed the starter.', '2027-03-09T00:01:00.000Z');
  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  ctx.source.clock.advance(120_000);

  await ctx.source.fire(fired);
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({ kind: 'handed-off', taken: [pending.key], passedOver: [] });
});

test('it leaves the taken occurrence pending in the working copy', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const deliveries = await ctx.readPendingDeliveries();

  expect(deliveries).toStrictEqual([
    {
      key: pending.key,
      definitionID: pending.definitionID,
      reminderHash: pending.hash,
      dueAt: '2027-03-09T00:05:00.000Z',
    },
  ]);
});

test('it leaves every file of the source as it found it', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();

  const before = await readTestFolderDigests(ctx.source.sourceDir);

  await ctx.createWorkingCopy();

  const after = await readTestFolderDigests(ctx.source.sourceDir);

  expect(after).toStrictEqual(before);
});

test('it refuses a second takeover into a committed working copy without reading the source', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const expectedSource = await ctx.source.readFingerprint();

  await ctx.createWorkingCopy({ expectedSource });

  await rm(ctx.source.sourceDir, { recursive: true });

  const takeover = await ctx.createWorkingCopy({ expectedSource });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'already-handed-off',
    reason: expect.any(String),
  });
});

test('it refuses a working copy path that already holds a folder', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await mkdir(ctx.source.dataDir);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'target-exists',
    reason: expect.any(String),
  });
});

test('it refuses while v1 still holds its writer lock', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-running',
    reason: expect.any(String),
  });
});

test('it refuses a source whose WAL holds pages that v1 never saved', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await writeFile(join(ctx.source.sourceDir, 'nixie.db-wal'), 'unsaved pages');

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-not-stopped',
    reason: expect.any(String),
  });
});

test('it refuses a source with no key store', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await rm(join(ctx.source.sourceDir, 'keys.db'));

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'files-missing',
    reason: expect.any(String),
  });
});

test('it refuses when the deployment key file is missing', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({
    keyFile: join(ctx.source.sourceDir, 'no-such-key'),
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'key-missing',
    reason: expect.any(String),
  });
});

test('it refuses a deployment key that does not open the stored record keys', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({ keyFile: ctx.source.otherKeyFile });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'key-mismatch',
    reason: expect.any(String),
  });
});

test('it refuses a source with no stored record key to check the deployment key against', async () => {
  const ctx = await setupTest();

  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'key-store-empty',
    reason: expect.any(String),
  });
});

test('it refuses a record key that is gone with no forget or expiry behind it', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const lost = await ctx.source.writeSealedMessage('Mend the sail.');

  await removeTestRecordKey(ctx.source.log, lost);

  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'key-rows-missing',
    reason: expect.any(String),
  });
});

test('it refuses while nixie is paused, which holds v1 reminders back', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.pause();
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-held',
    reason: expect.any(String),
  });
});

test('it passes over a re-armed one-shot whose key trigger_keys holds', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const fired = await ctx.source.setReminder('Feed the starter.', '2027-03-09T00:01:00.000Z');

  ctx.source.clock.advance(120_000);

  await ctx.source.fire(fired);
  await ctx.source.stop();

  await seedTestRearmedDefinition(ctx.source.sourceDir, fired.definitionID, fired.hash);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'handed-off',
    taken: [],
    passedOver: [{ definitionID: fired.definitionID, reason: 'spent' }],
  });
});

test('it refuses a re-armed one-shot that the log shows fired and trigger_keys lacks', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const fired = await ctx.source.setReminder('Feed the starter.', '2027-03-09T00:01:00.000Z');

  ctx.source.clock.advance(120_000);

  await ctx.source.fire(fired);
  await ctx.source.stop();

  await seedTestRearmedDefinition(ctx.source.sourceDir, fired.definitionID, fired.hash);
  await seedTestLostTriggerKey(ctx.source.sourceDir, fired.key);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'projection-behind',
    reason: expect.any(String),
  });
});

test('it refuses a live reminder that has no trigger definition', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();

  await seedTestLostTriggerDefinition(ctx.source.sourceDir, pending.definitionID);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'projection-behind',
    reason: expect.any(String),
  });
});

test('it refuses a reminder whose version reminder_versions lacks', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();

  await seedTestLostReminderVersion(ctx.source.sourceDir, pending.hash);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'content-missing',
    reason: expect.any(String),
  });
});

test('it leaves no working copy and no staging folder behind a refusal after the copy', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const before = await readdir(dirname(ctx.source.dataDir));

  await ctx.createWorkingCopy({ keyFile: ctx.source.otherKeyFile });

  const after = await readdir(dirname(ctx.source.dataDir));

  expect(after.toSorted()).toStrictEqual(before.toSorted());
});

test.each([
  { name: 'the old fixed staging name', suffix: '.handoff' },
  { name: 'the residue of a killed takeover', suffix: '.handoff-Kq81Zt' },
])('it leaves a folder at $name untouched', async (row) => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const neighbour = `${ctx.source.dataDir}${row.suffix}`;

  await mkdir(neighbour);
  await writeFile(join(neighbour, 'sentinel.txt'), 'keep me');

  const before = await readTestFolderDigests(neighbour);

  await ctx.createWorkingCopy();

  const after = await readTestFolderDigests(neighbour);

  expect(after).toStrictEqual(before);
});

test('it hands off a source that sits at the old fixed staging path and leaves it as it was', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const sourceDir = `${ctx.source.dataDir}.handoff`;

  await rename(ctx.source.sourceDir, sourceDir);

  const before = await readTestFolderDigests(sourceDir);
  const read = await readSourceFingerprint(sourceDir);

  invariant(read.kind === 'read');

  const takeover = await ctx.createWorkingCopy({ sourceDir, expectedSource: read.fingerprint });
  const after = await readTestFolderDigests(sourceDir);

  expect({ takeover, after }).toStrictEqual({
    takeover: { kind: 'handed-off', taken: [], passedOver: [] },
    after: before,
  });
});

test.each([
  { name: 'the v1 folder itself', path: (sourceDir: string) => sourceDir },
  { name: 'a folder inside the v1 folder', path: (sourceDir: string) => join(sourceDir, 'copy') },
])('it refuses $name as the target before it opens anything', async (row) => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const before = await readTestFolderDigests(ctx.source.sourceDir);
  const takeover = await ctx.createWorkingCopy({ dataDir: row.path(ctx.source.sourceDir) });
  const after = await readTestFolderDigests(ctx.source.sourceDir);

  expect({ takeover, after }).toStrictEqual({
    takeover: { kind: 'refused', code: 'target-in-source', reason: expect.any(String) },
    after: before,
  });
});

test('it refuses a target that is a link to the v1 folder before it opens anything', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await symlink(ctx.source.sourceDir, ctx.source.dataDir);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'target-in-source',
    reason: expect.any(String),
  });
});

test('it takes over a source with a forgotten sealed record', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.writeSealedMessage('Buy oat milk.');
  await ctx.source.forget(sequence);
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({ kind: 'handed-off', taken: [], passedOver: [] });
});

test('it refuses a record whose text does not decrypt with its own key', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.stop();

  await seedTestSwappedRecordKey(ctx.source.sourceDir, ctx.source.log.deploymentKey, sequence);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'copy-damaged',
    reason: expect.any(String),
  });
});

test('it refuses a folder that holds a backup v1 never finished writing', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await writeFile(getBackupMarkerPath(ctx.source.sourceDir), '');

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-incomplete',
    reason: expect.any(String),
  });
});

test('it refuses a source that holds a restore v1 has not finished', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await writeFile(getRestoreMarkerPath(ctx.source.sourceDir), '');

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-restoring',
    reason: expect.any(String),
  });
});

test('it refuses a stored record key that the deployment key does not unwrap', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await seedTestExtraRecordKey(ctx.source.sourceDir);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'key-mismatch',
    reason: expect.any(String),
  });
});

test('it refuses while a hold that a v1 feature adds stands on the conversation', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({
    holdSources: [{ reason: 'spend', check: () => sql`1`, readSince: () => Promise.resolve(null) }],
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-held',
    reason: expect.any(String),
  });
});

test('it takes over while a feature hold does not stand on the conversation', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({
    holdSources: [{ reason: 'spend', check: () => sql`0`, readSince: () => Promise.resolve(null) }],
  });

  expect(takeover).toStrictEqual({ kind: 'handed-off', taken: [], passedOver: [] });
});

test('it refuses a copy that fails v1 own copy check', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await seedTestLostMemoryTable(ctx.source.sourceDir);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'copy-damaged',
    reason: expect.any(String),
  });
});

test('it refuses a source with an erasure v1 has not finished', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.writeSealedMessage('Mend the sail.');
  await ctx.source.beginForget(sequence);
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'erasure-open',
    reason: expect.any(String),
  });
});

test('it commits one of two takeovers that race on one source', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const expectedSource = await ctx.source.readFingerprint();

  const results = await Promise.all([
    ctx.createWorkingCopy({ expectedSource }),
    ctx.createWorkingCopy({ expectedSource }),
  ]);

  expect(results.map((result) => result.kind).toSorted()).toStrictEqual(['handed-off', 'refused']);
});

test('it refuses a stale copy of v1 against the fingerprint of the final stopped folder', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const fired = await ctx.source.setReminder('Feed the starter.', '2027-03-09T00:01:00.000Z');

  await ctx.source.stop();

  const staleDir = `${ctx.source.sourceDir}-stale`;

  await cp(ctx.source.sourceDir, staleDir, { recursive: true });
  await seedTestLostTriggerDefinition(ctx.source.sourceDir, fired.definitionID);

  const expectedSource = await ctx.source.readFingerprint();
  const takeover = await ctx.createWorkingCopy({ sourceDir: staleDir, expectedSource });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-stale',
    reason: expect.any(String),
  });
});

test('it refuses a source whose key store changed after the fingerprint', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const expectedSource = await ctx.source.readFingerprint();

  await seedTestExtraRecordKey(ctx.source.sourceDir);

  const takeover = await ctx.createWorkingCopy({ expectedSource });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'source-stale',
    reason: expect.any(String),
  });
});

test('it refuses an expected fingerprint that is not two SHA-256 digests', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'not-a-digest', 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toStrictEqual({
    kind: 'refused',
    code: 'expected-source-invalid',
    reason: expect.any(String),
  });
});
