import type { Impact } from '@heynixie/kernel';

export const FILES_SERVICE = 'files';
export const FILE_SUBJECT_TYPE = 'files.file';

// What the storage holds under a file's ID, apart from the file itself, so erasing the file leaves the
// note that its bytes must go.
export const BYTES_SUBJECT_TYPE = 'files.bytes';

export const FILE_KINDS = {
  // noted before the bytes are put, so a crash leaves nothing unknown
  staged: 'files.staged',

  // holds the file's name and the key that opens its bytes
  saved: 'files.saved',
  opened: 'files.opened',

  // no longer wanted, and not yet removed
  dropped: 'files.dropped',
  removed: 'files.removed',
} as const;

// The types of the pictures that nixie shows. A file of any other type is only downloaded.
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

// An uploaded picture's longer side, as the model reads a picture best.
export const PICTURE_LONG_EDGE = 1568;

// The most an uploaded picture keeps once shrunk, so its base64 form stays under the 10 MB a model
// request takes for one picture.
export const STORED_PICTURE_MAX_BYTES = 5 * 1024 * 1024;

// How long a staged file waits for the transaction that saves it.
export const STAGED_MS = 60 * 60 * 1000;

// What an operation that only reads files does.
export const READS_FILES: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};
