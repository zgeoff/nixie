import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { FileGiver, FilesScope } from '../types.ts';
import { findOwningThread } from './find-owning-thread.ts';

export interface OpenRules {
  // The one actor that opens any file.
  readonly userID: string;

  // The subject type of what files are opened to, as it stands in an action's cause.
  readonly threadType: string;
}

// Whether whoever asks may open the saved file: the user, the thread it was made in or given to, or,
// for a feature that asks in its own name, the feature that saved it.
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

  const opened = await tx.db
    .selectFrom('files_opens')
    .select('thread_id')
    .where('file_id', '=', fileID)
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  return opened !== undefined;
}
