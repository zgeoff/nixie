import { files } from '@heynixie/files';
import type { FileStorage, FilesOptions, FilesService } from '@heynixie/files';
import { FILE_UPLOADS, PICTURE_UPLOADS, RECORDING_UPLOADS } from './constants.ts';

export function buildNixieFiles(
  storage: FileStorage | null,
  scrubBytes: FilesOptions['scrubBytes'],
): FilesService {
  return files.create({
    storage,
    threadType: 'threads.thread',
    scrubBytes,
    uploads: [PICTURE_UPLOADS, RECORDING_UPLOADS, FILE_UPLOADS],
  });
}
