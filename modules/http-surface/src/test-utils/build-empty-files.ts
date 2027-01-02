import type { FilesPort } from '../types.ts';

// The files of a nixie that holds none, for a test that opens no file.
export function buildEmptyFiles(): FilesPort {
  return {
    operations: { upload: 'files.upload', open: 'files.open' },
    writeUpload: () => Promise.resolve({ kind: 'no-upload' }),
    readOpened: () => Promise.resolve({ kind: 'missing' }),
    readThumbnail: () => Promise.resolve({ kind: 'missing' }),
  };
}
