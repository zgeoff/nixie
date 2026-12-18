import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_KINDS } from '../constants.ts';
import type { FilesTables } from '../types.ts';

const staged = z.object({ atMs: z.int() });

const kept = z.object({
  feature: z.string(),
  mediaType: z.string(),
  bytes: z.int(),
  threadIDs: z.array(z.string()),
});

const opened = z.object({ threadID: z.string() });

export const FILES_PROJECTION: Projection<FilesTables> = {
  name: 'files',
  version: '1',
  kinds: Object.values(FILE_KINDS),
  reset: async (db) => {
    await db.deleteFrom('files_files').execute();
    await db.deleteFrom('files_opens').execute();
  },
  apply: async (db, event) => {
    const fileID = event.subject.id;

    if (event.kind === FILE_KINDS.staged) {
      await db
        .insertInto('files_files')
        .values({
          file_id: fileID,
          state: 'staged',
          staged_at_ms: staged.parse(event.clear).atMs,
          event_id: null,
          feature: null,
          media_type: null,
          bytes: null,
        })
        .execute();

      return;
    }

    if (event.kind === FILE_KINDS.kept) {
      const clear = kept.parse(event.clear);

      await db
        .updateTable('files_files')
        .set({
          state: 'kept',
          event_id: event.eventID,
          feature: clear.feature,
          media_type: clear.mediaType,
          bytes: clear.bytes,
        })
        .where('file_id', '=', fileID)
        .execute();

      for (const threadID of clear.threadIDs) {
        await db
          .insertInto('files_opens')
          .values({ file_id: fileID, thread_id: threadID })
          .execute();
      }

      return;
    }

    if (event.kind === FILE_KINDS.opened) {
      await db
        .insertInto('files_opens')
        .values({ file_id: fileID, thread_id: opened.parse(event.clear).threadID })
        .execute();

      return;
    }

    if (event.kind === FILE_KINDS.dropped) {
      await db
        .updateTable('files_files')
        .set({ state: 'dropped' })
        .where('file_id', '=', fileID)
        .execute();

      return;
    }

    await db.deleteFrom('files_files').where('file_id', '=', fileID).execute();
  },

  // The key went with the event, so nothing opens the bytes any more. They are removed next.
  forget: async (db, event) => {
    if (event.kind !== FILE_KINDS.kept) {
      return;
    }

    await db
      .updateTable('files_files')
      .set({ state: 'dropped', event_id: null })
      .where('file_id', '=', event.subject.id)
      .execute();

    await db.deleteFrom('files_opens').where('file_id', '=', event.subject.id).execute();
  },
};
