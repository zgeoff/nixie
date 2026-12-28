import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { files } from '@heynixie/files';
import type { FileStorage, FilesOptions, FilesService } from '@heynixie/files';
import type { WiredReadPort } from '@heynixie/kernel';
import type { Actors } from '../start/types.ts';
import { PICTURE_UPLOADS, RECORDING_UPLOADS } from './constants.ts';

export interface NixieFilesNeeds {
  // Whether something can listen to a recording now, so nixie takes one.
  readonly isListening: WiredReadPort<[], boolean>;
  readonly pickSharedThread: WiredReadPort<[threadID: string], string | null>;
}

// The files service of the standard distribution: you open any file, the conversation opens every file
// you uploaded, and a thread opens the files it made or was given. Each run of a one-off opens the files
// that an import gave its task, too.
export function buildNixieFiles(
  actors: Actors,
  storage: FileStorage | null,
  scrubBytes: FilesOptions['scrubBytes'],
  needs: NixieFilesNeeds,
): FilesService {
  return files.create({
    storage,
    userID: actors.owner.id,
    threadType: 'threads.thread',
    pickSharedThread: needs.pickSharedThread,
    opensUploads: (threadID) => threadID === CONVERSATION_THREAD_ID,
    scrubBytes,
    uploads: [PICTURE_UPLOADS, { ...RECORDING_UPLOADS, isOn: needs.isListening }],
  });
}
