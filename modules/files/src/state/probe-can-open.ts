import type { ReadTx, WiredReadPort } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { FILES_SERVICE } from '../constants.ts';
import type { FileGiver, FilesScope } from '../types.ts';
import { findOwningThread } from './find-owning-thread.ts';

export interface OpenRules {
  // The one actor that opens any file.
  readonly userID: string;

  // The subject type of what files are opened to, as it stands in an action's cause.
  readonly threadType: string;

  // The thread whose files a thread opens beside its own, such as the one that holds what a task made
  // in an earlier system, for one run of that task. null for none. Left out, no thread has one.
  readonly pickSharedThread?: WiredReadPort<[threadID: string], string | null>;

  // Whether a thread opens every file you uploaded, as the one where you talk to nixie does. Left out,
  // no thread does.
  readonly opensUploads?: (threadID: string) => boolean;
}

// Whether whoever asks may open the saved file: the user, the thread it was made in or given to, a
// thread that shares that one's files, any thread when the save shared it, a thread that opens every
// upload, or, for a feature that asks in its own name, the feature that saved it.
export async function probeCanOpen(
  tx: ReadTx<FilesScope>,
  openRules: OpenRules,
  fileID: string,
  asker: FileGiver,
): Promise<boolean> {
  if (asker.kind === 'feature') {
    const row = await tx.db
      .selectFrom('files_files')
      .select('file_id')
      .where('file_id', '=', fileID)
      .where('state', '=', 'saved')
      .where('feature', '=', asker.name)
      .executeTakeFirst();

    return row !== undefined;
  }

  if (asker.kind === 'action' && asker.action.actor.id === openRules.userID) {
    return true;
  }

  const threadID = match(asker)
    .with({ kind: 'thread' }, (thread) => thread.threadID)
    .with({ kind: 'action' }, (action) =>
      findOwningThread(action.action.cause, openRules.threadType),
    )
    .exhaustive();

  if (threadID === null) {
    return false;
  }

  const row = await tx.db
    .selectFrom('files_files')
    .select(['feature', 'is_shared'])
    .where('file_id', '=', fileID)
    .where('state', '=', 'saved')
    .executeTakeFirst();

  if (row === undefined) {
    return false;
  }

  const isOpenUpload = row.feature === FILES_SERVICE && openRules.opensUploads?.(threadID) === true;

  if (row.is_shared === 1 || isOpenUpload) {
    return true;
  }

  const sharedID = await openRules.pickSharedThread?.(tx.wired, threadID);

  const threadIDs = sharedID === undefined || sharedID === null ? [threadID] : [threadID, sharedID];

  const opened = await tx.db
    .selectFrom('files_opens')
    .select('thread_id')
    .where('file_id', '=', fileID)
    .where('thread_id', 'in', threadIDs)
    .executeTakeFirst();

  return opened !== undefined;
}
