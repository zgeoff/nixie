import { expect, test } from 'bun:test';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { startDatabase } from '@heynixie/db/database';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { readPendingDeliveries } from '../runtime/read-pending-deliveries';
import {
  readTestFolderDigests,
  seedTestExtraRecordKey,
  seedTestLostReminderVersion,
  seedTestLostTriggerDefinition,
  seedTestLostTriggerKey,
  seedTestRearmedDefinition,
  startTestSource,
} from '../test-utils';
import type { SourceFingerprint } from '../types';
import { createWorkingCopy } from './create-working-copy';

async function setupTest() {
  const source = await startTestSource();

  return {
    source,
    createWorkingCopy: async (
      options: { keyFile?: string; sourceDir?: string; expectedSource?: SourceFingerprint } = {},
    ) => {
      const fingerprint = options.expectedSource ?? source.readFingerprint();

      return createWorkingCopy({
        sourceDir: options.sourceDir ?? source.sourceDir,
        dataDir: source.dataDir,
        keyFile: options.keyFile ?? source.keyFile,
        expectedSource: await fingerprint,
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

  expect(takeover).toMatchObject({ kind: 'refused', code: 'already-handed-off' });
});

test('it refuses a working copy path that already holds a folder', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await mkdir(ctx.source.dataDir);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toMatchObject({ kind: 'refused', code: 'target-exists' });
});

test('it refuses while v1 still holds its writer lock', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toMatchObject({ kind: 'refused', code: 'source-running' });
});

test('it refuses a source whose WAL holds pages that v1 never saved', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await writeFile(join(ctx.source.sourceDir, 'nixie.db-wal'), 'unsaved pages');

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toMatchObject({ kind: 'refused', code: 'source-not-stopped' });
});

test('it refuses a source with no key store', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await rm(join(ctx.source.sourceDir, 'keys.db'));

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'a'.repeat(64), 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toMatchObject({ kind: 'refused', code: 'files-missing' });
});

test('it refuses when the deployment key file is missing', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({
    keyFile: join(ctx.source.sourceDir, 'no-such-key'),
  });

  expect(takeover).toMatchObject({ kind: 'refused', code: 'key-missing' });
});

test('it refuses a deployment key that does not open the stored record keys', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({ keyFile: ctx.source.otherKeyFile });

  expect(takeover).toMatchObject({ kind: 'refused', code: 'key-mismatch' });
});

test('it refuses a source with no stored record key to check the deployment key against', async () => {
  const ctx = await setupTest();

  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toMatchObject({ kind: 'refused', code: 'key-store-empty' });
});

test('it refuses a record key that is gone with no forget or expiry behind it', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const lost = await ctx.source.writeSealedMessage('Mend the sail.');

  await removeTestRecordKey(ctx.source.log, lost);

  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toMatchObject({ kind: 'refused', code: 'key-rows-missing' });
});

test('it refuses while nixie is paused, which holds v1 reminders back', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.pause();
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toMatchObject({ kind: 'refused', code: 'source-held' });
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

  expect(takeover).toMatchObject({ kind: 'refused', code: 'projection-behind' });
});

test('it refuses a live reminder that has no trigger definition', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();

  await seedTestLostTriggerDefinition(ctx.source.sourceDir, pending.definitionID);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toMatchObject({ kind: 'refused', code: 'projection-behind' });
});

test('it refuses a reminder whose version reminder_versions lacks', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();

  await seedTestLostReminderVersion(ctx.source.sourceDir, pending.hash);

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toMatchObject({ kind: 'refused', code: 'content-missing' });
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

test('it replaces a staging folder that an interrupted takeover left behind', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await mkdir(`${ctx.source.dataDir}.handoff`);
  await writeFile(join(`${ctx.source.dataDir}.handoff`, 'nixie.db'), 'half a copy');

  const takeover = await ctx.createWorkingCopy();

  expect(takeover).toStrictEqual({ kind: 'handed-off', taken: [], passedOver: [] });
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

  expect(takeover).toMatchObject({ kind: 'refused', code: 'source-stale' });
});

test('it refuses a source whose key store changed after the fingerprint', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const expectedSource = await ctx.source.readFingerprint();

  await seedTestExtraRecordKey(ctx.source.sourceDir);

  const takeover = await ctx.createWorkingCopy({ expectedSource });

  expect(takeover).toMatchObject({ kind: 'refused', code: 'source-stale' });
});

test('it refuses an expected fingerprint that is not two SHA-256 digests', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const takeover = await ctx.createWorkingCopy({
    expectedSource: { 'nixie.db': 'not-a-digest', 'keys.db': 'b'.repeat(64) },
  });

  expect(takeover).toMatchObject({ kind: 'refused', code: 'expected-source-invalid' });
});
