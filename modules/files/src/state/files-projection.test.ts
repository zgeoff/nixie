import { expect, test } from 'bun:test';
import type { Reference } from '@heynixie/events';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { FILE_KINDS } from '../constants.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FilesTables } from '../types.ts';
import { FILES_PROJECTION } from './files-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<FilesTables>('files', FILES_MIGRATIONS),
    projection: FILES_PROJECTION,
    readRows: (db) =>
      db
        .selectFrom('files_files')
        .select(['file_id', 'made_with_type', 'made_with_id'])
        .orderBy('saved_seq')
        .execute(),
  });

  return {
    ...store,
    writeSaved: async (fileID: string, references: readonly Reference[]) => {
      await store.append(
        {
          kind: FILE_KINDS.staged,
          subject: { type: 'files.bytes', id: fileID },
          clear: { atMs: 1000 },
        },
        1000,
      );

      await store.append(
        {
          kind: FILE_KINDS.saved,
          subject: { type: 'files.file', id: fileID },
          references,
          clear: {
            feature: 'shed',
            mediaType: 'image/png',
            ruleType: 'image/png',
            bytes: 8,
            threadIDs: [],
            isListed: false,
          },
          payload: { name: 'cedar.png', key: '', durationMs: null },
        },
        1000,
      );
    },
  };
}

test('it keeps what a file was made with, live and after rebuilding', async () => {
  const ctx = await setupTest();

  await ctx.writeSaved('unowned', []);

  await ctx.writeSaved('owned', [
    { role: 'made-with', target: { type: 'shed.page', id: 'atlas' } },
  ]);

  const rows = await ctx.readLiveAndRebuilt();

  const expected = [
    { file_id: 'unowned', made_with_type: null, made_with_id: null },
    { file_id: 'owned', made_with_type: 'shed.page', made_with_id: 'atlas' },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});
