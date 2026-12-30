import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { BYTES_SUBJECT_TYPE, FILE_KINDS } from '../constants.ts';
import type { FilesTables } from '../types.ts';
import { parseOpenedClear } from './parse-opened-clear.ts';
import { parseSavedClear } from './parse-saved-clear.ts';
import { parseStagedClear } from './parse-staged-clear.ts';

// What the row of a file holds before it is saved, and again once it is forgotten.
const UNSAVED = {
  event_id: null,
  feature: null,
  media_type: null,
  rule_type: null,
  bytes: null,
  saved_seq: null,
  saved_at_ms: null,
  made_with_type: null,
  made_with_id: null,
  has_legacy_reference: 0,
  is_shared: 0,
  is_listed: 1,
  thread_id: null,
  made_in_thread_id: null,
};

export const FILES_PROJECTION: Projection<FilesTables> = {
  name: 'files',
  version: 5,
  kinds: Object.values(FILE_KINDS),
  reset: async (db) => {
    await db.deleteFrom('files_files').execute();
    await db.deleteFrom('files_opens').execute();
  },
  apply: writeEvent,
  forget: async (db, event, isReplaying) => {
    // Older stores allowed erasing the bytes record. Its clear fields still track the file
    // from staging through removal, even when the save itself was forgotten.
    if (isReplaying === true && event.subject.type === BYTES_SUBJECT_TYPE) {
      await writeEvent(db, event);

      return;
    }

    if (event.kind !== FILE_KINDS.saved) {
      return;
    }

    await db
      .updateTable('files_files')
      .set({ ...UNSAVED, state: 'dropped' })
      .where('file_id', '=', event.subject.id)
      .execute();

    await db.deleteFrom('files_opens').where('file_id', '=', event.subject.id).execute();
  },
};

type Db = Parameters<Projection<FilesTables>['apply']>[0];

async function writeEvent(db: Db, event: EventEnvelope): Promise<void> {
  const fileID = event.subject.id;

  await match(event.kind)
    .with(FILE_KINDS.staged, async () => {
      await db
        .insertInto('files_files')
        .values({
          file_id: fileID,
          state: 'staged',
          staged_at_ms:
            event.isClearLost === true ? event.atMs : parseStagedClear(event.clear).atMs,
          ...UNSAVED,
        })
        .execute();
    })
    .with(FILE_KINDS.saved, async () => {
      const clear = parseSavedClear(event.clear);
      const owner = event.references.find((reference) => reference.role === 'made-with');
      const madeWith = owner ?? event.references.find((reference) => reference.role === 'copies');

      await db
        .updateTable('files_files')
        .set({
          state: 'saved',
          event_id: event.eventID,
          feature: clear.feature,
          media_type: clear.mediaType,
          rule_type: clear.ruleType,
          bytes: clear.bytes,
          saved_seq: event.seq,
          saved_at_ms: event.atMs,
          made_with_type: madeWith?.target.type ?? null,
          made_with_id: madeWith?.target.id ?? null,
          has_legacy_reference: madeWith?.role === 'copies' ? 1 : 0,
          is_shared: clear.isShared ? 1 : 0,
          is_listed: clear.isListed ? 1 : 0,
          thread_id: clear.threadIDs[0] ?? null,
          made_in_thread_id: clear.threadIDs[0] ?? null,
        })
        .where('file_id', '=', fileID)
        .execute();

      await writeOpens(db, fileID, clear.threadIDs);
    })
    .with(FILE_KINDS.opened, async () => {
      const threadID = parseOpenedClear(event.clear).threadID;

      const row = await db
        .selectFrom('files_files')
        .select('state')
        .where('file_id', '=', fileID)
        .executeTakeFirst();

      // in a rebuild, a forgotten file is dropped before the event that opened it comes
      if (row?.state !== 'saved') {
        return;
      }

      await db
        .updateTable('files_files')
        .set({ thread_id: threadID })
        .where('file_id', '=', fileID)
        .where('thread_id', 'is', null)
        .execute();

      await writeOpens(db, fileID, [threadID]);
    })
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
}

async function writeOpens(db: Db, fileID: string, threadIDs: readonly string[]): Promise<void> {
  for (const threadID of threadIDs) {
    await db
      .insertInto('files_opens')
      .values({ file_id: fileID, thread_id: threadID })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}
