import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { FILE_KINDS } from '../constants.ts';
import type { FilesTables } from '../types.ts';

const staged = z.object({ atMs: z.int() });

const saved = z.object({
  feature: z.string(),
  mediaType: z.string(),
  ruleType: z.string(),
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

    await match(event.kind)
      .with(FILE_KINDS.staged, async () => {
        await db
          .insertInto('files_files')
          .values({
            file_id: fileID,
            state: 'staged',
            staged_at_ms: staged.parse(event.clear).atMs,
            event_id: null,
            feature: null,
            media_type: null,
            rule_type: null,
            bytes: null,
          })
          .execute();
      })
      .with(FILE_KINDS.saved, async () => {
        const clear = saved.parse(event.clear);

        await db
          .updateTable('files_files')
          .set({
            state: 'saved',
            event_id: event.eventID,
            feature: clear.feature,
            media_type: clear.mediaType,
            rule_type: clear.ruleType,
            bytes: clear.bytes,
          })
          .where('file_id', '=', fileID)
          .execute();

        await writeOpens(db, fileID, clear.threadIDs);
      })
      .with(FILE_KINDS.opened, () => writeOpens(db, fileID, [opened.parse(event.clear).threadID]))
      .with(FILE_KINDS.dropped, async () => {
        await db
          .updateTable('files_files')
          .set({ state: 'dropped' })
          .where('file_id', '=', fileID)
          .execute();
      })
      .with(FILE_KINDS.removed, async () => {
        await db.deleteFrom('files_files').where('file_id', '=', fileID).execute();
        await db.deleteFrom('files_opens').where('file_id', '=', fileID).execute();
      })
      .otherwise(() => Promise.resolve());
  },

  // The key went with the event, so nothing opens the bytes any more. They are removed next.
  forget: async (db, event) => {
    if (event.kind !== FILE_KINDS.saved) {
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

type Db = Parameters<Projection<FilesTables>['apply']>[0];

async function writeOpens(db: Db, fileID: string, threadIDs: readonly string[]): Promise<void> {
  for (const threadID of threadIDs) {
    await db
      .insertInto('files_opens')
      .values({ file_id: fileID, thread_id: threadID })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}
