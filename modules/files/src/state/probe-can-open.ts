import type { ReadTx } from '@heynixie/kernel';
import type { FileGiver, FilesScope } from '../types.ts';
import { collectThreads } from './collect-threads.ts';

export interface OpenRules {
  // The one actor that opens any file.
  readonly userID: string;

  // The subject type of what files are opened to, as it stands in an action's cause.
  readonly threadType: string;
}

// Whether whoever asks may open the file: the user, a thread it was made in or given to, or, with no
// thread behind it, the feature that kept it.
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
      .where('state', '=', 'kept')
      .where('feature', '=', asker.name)
      .executeTakeFirst();

    return row !== undefined;
  }

  if (asker.kind === 'action' && asker.action.actor.id === openRules.userID) {
    return true;
  }

  const threadIDs =
    asker.kind === 'thread'
      ? [asker.threadID]
      : collectThreads(asker.action.cause, openRules.threadType);

  if (threadIDs.length === 0) {
    return false;
  }

  const opened = await tx.db
    .selectFrom('files_opens')
    .select('thread_id')
    .where('file_id', '=', fileID)
    .where('thread_id', 'in', threadIDs)
    .executeTakeFirst();

  return opened !== undefined;
}
