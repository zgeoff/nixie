import { expect, test } from 'bun:test';
import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { FILE_KINDS } from '../constants.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FilesTables } from '../types.ts';
import { FILES_PROJECTION } from './files-projection.ts';

test('it recovers which saves named an owner when upgrading a store with older copies references', async () => {
  const owner = buildOwner<FilesTables>('files', FILES_MIGRATIONS);

  const store = await createTestStore([
    EVENTS_OWNER,
    { name: 'files', migrations: FILES_MIGRATIONS.slice(0, 3) },
  ]);

  const ids = createTestIDs();
  const keyRing = openLocalKeyRing(ids.bytes(32));

  const open = (projection: typeof FILES_PROJECTION) =>
    openEventLog({
      keyRing,
      ids,
      projections: [buildOwnedProjections(owner, [projection])],
      inMemory: [],
    });

  const older = open({
    ...FILES_PROJECTION,
    version: 2,
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
  });

  await store.withWriteTransaction(async (tx) => {
    await older.bindKeyRing(tx);
    await older.syncProjections(tx);

    for (const role of ['copies', 'made-with']) {
      const id = ids.uuid();

      await older.append(tx, {
        eventID: ids.uuid(),
        actorID: 'owner',
        atMs: 1000,
        kind: FILE_KINDS.staged,
        subject: { type: 'files.bytes', id },
        clear: { atMs: 1000 },
        payload: {},
      });

      await older.append(tx, {
        eventID: ids.uuid(),
        actorID: 'owner',
        atMs: 1000,
        kind: FILE_KINDS.saved,
        subject: { type: 'files.file', id },
        clear: {
          feature: 'shed',
          mediaType: 'image/png',
          ruleType: 'image/png',
          bytes: 8,
          threadIDs: role === 'made-with' ? ['pond'] : [],
          isListed: false,
        },
        references: [{ role, target: { type: 'shed.picture', id: 'pond' } }],
        payload: { name: 'pond.png', key: '', durationMs: null },
      });

      await older.append(tx, {
        eventID: ids.uuid(),
        actorID: 'owner',
        atMs: 1000,
        kind: FILE_KINDS.opened,
        subject: { type: 'files.bytes', id },
        clear: { threadID: 'garden' },
        payload: {},
      });
    }
  });

  await store.runMigrations([EVENTS_OWNER, owner], 2000);
  await store.withWriteTransaction((tx) => open(FILES_PROJECTION).syncProjections(tx));

  const rows = await store.withReadTransaction((tx) =>
    owner
      .toTables(tx)
      .selectFrom('files_files')
      .select(['made_with_id', 'has_legacy_reference', 'thread_id', 'made_in_thread_id'])
      .orderBy('saved_seq')
      .execute(),
  );

  expect(rows).toStrictEqual([
    { made_with_id: 'pond', has_legacy_reference: 1, thread_id: 'garden', made_in_thread_id: null },
    { made_with_id: 'pond', has_legacy_reference: 0, thread_id: 'pond', made_in_thread_id: 'pond' },
  ]);
});
