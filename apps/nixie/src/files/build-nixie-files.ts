import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { files } from '@heynixie/files';
import type { FileStorage, FilesOptions, FilesService } from '@heynixie/files';
import { pickTaskThreadID } from '@heynixie/tasks';
import type { Actors } from '../start/types.ts';
import { NIXIE_UPLOADS } from './constants.ts';

// A plan built only to be listed keeps no bytes, so its storage refuses every call.
const NO_STORAGE: FileStorage = {
  isInStore: false,
  write: () => Promise.reject(new Error('this nixie keeps no files')),
  read: () => Promise.reject(new Error('this nixie keeps no files')),
  remove: () => Promise.reject(new Error('this nixie keeps no files')),
};

// The files service of the standard distribution: you open any file, the conversation opens every file
// you uploaded, and a thread opens the files it made or was given. Each run of a one-off opens the files
// that an import gave its task, too.
export function buildNixieFiles(
  actors: Actors,
  storage: FileStorage | null,
  scrubBytes: FilesOptions['scrubBytes'],
): FilesService {
  return files.create({
    storage: storage ?? NO_STORAGE,
    userID: actors.owner.id,
    threadType: 'threads.thread',
    pickSharedThread: pickTaskThreadID,
    opensUploads: (threadID) => threadID === CONVERSATION_THREAD_ID,
    scrubBytes,
    uploads: NIXIE_UPLOADS,
  });
}
