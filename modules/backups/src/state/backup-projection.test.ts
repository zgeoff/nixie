import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { BACKUP_MIGRATIONS } from '../schema/backup-migrations.ts';
import type { BackupsTables } from '../types.ts';
import { backupProjection } from './backup-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<BackupsTables>('backups', BACKUP_MIGRATIONS),
    projection: backupProjection,
    readRows: (db) => db.selectFrom('backups_sets').selectAll().orderBy('set_id').execute(),
  });

  return {
    ...projection,
    append: (
      kind: string,
      setID: string,
      payload: Record<string, string | number | null>,
      atMs: number,
    ) => projection.append({ kind, subject: { type: 'backups.set', id: setID }, payload }, atMs),
  };
}

test('it builds the same rows live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.append('backups.asked', 'asked', {}, 1000);
  await ctx.append('backups.staged', 'asked', { set: 41, logSeq: 7, why: 'asked' }, 2000);

  const received = await ctx.append(
    'backups.received',
    'asked',
    { set: 41, outcome: 'published', failure: null },
    3000,
  );

  const checked = await ctx.append(
    'backups.checked',
    'asked',
    { outcome: 'opens', reason: null },
    4000,
  );

  await ctx.append('backups.staged', 'stale', { set: 42, logSeq: 9, why: 'schedule' }, 5000);
  await ctx.append('backups.withdrawn', 'stale', { set: 42 }, 6000);

  const rows = [
    {
      set_id: 'asked',
      state: 'published' as const,
      set_number: 41,
      log_seq: 7,
      staged_at_ms: 2000,
      received_at_ms: 3000,
      received_event_id: received.eventID,
      check_outcome: 'opens' as const,
      checked_at_ms: 4000,
      checked_seq: checked.seq,
    },
    {
      set_id: 'stale',
      state: 'withdrawn' as const,
      set_number: 42,
      log_seq: 9,
      staged_at_ms: 5000,
      received_at_ms: null,
      received_event_id: null,
      check_outcome: null,
      checked_at_ms: null,
      checked_seq: null,
    },
  ];

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({ live: rows, rebuilt: rows });
});

test('it keeps a forgotten set gone, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.append('backups.staged', 'gone', { set: 1, logSeq: 7, why: 'schedule' }, 1000);
  await ctx.erase({ subject: { type: 'backups.set', id: 'gone' } });

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({ live: [], rebuilt: [] });
});
