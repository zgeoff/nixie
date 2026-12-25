import { isCallThreadID } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { files } from '@heynixie/files';
import type { FileStorage, FilesOptions, FilesService } from '@heynixie/files';
import { pickTaskThreadID } from '@heynixie/tasks';
import type { Actors } from '../start/types.ts';
import { NIXIE_UPLOADS } from './constants.ts';

// The files service of the standard distribution: you open any file, the conversation and a call open
// every file you uploaded, and a thread opens the files it made or was given. Each run of a one-off opens the files
// that an import gave its task, too.
export function buildNixieFiles(
  actors: Actors,
  storage: FileStorage | null,
  scrubBytes: FilesOptions['scrubBytes'],
): FilesService {
  return files.create({
    storage,
    userID: actors.owner.id,
    threadType: 'threads.thread',
    pickSharedThread: pickTaskThreadID,
    opensUploads: (threadID) => threadID === CONVERSATION_THREAD_ID || isCallThreadID(threadID),
    scrubBytes,
    uploads: NIXIE_UPLOADS,
  });
}
