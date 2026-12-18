export const FILES_SERVICE = 'files';
export const FILE_SUBJECT_TYPE = 'files.file';

// What the storage holds under a file's ID, apart from the file itself, so erasing the file leaves the
// note that its bytes must go.
export const BYTES_SUBJECT_TYPE = 'files.bytes';

export const FILE_KINDS = {
  // noted before the bytes are put, so a crash leaves nothing unknown
  staged: 'files.staged',

  // holds the file's name and the key that opens its bytes
  kept: 'files.kept',
  opened: 'files.opened',

  // no longer wanted, and not yet removed
  dropped: 'files.dropped',
  removed: 'files.removed',
} as const;
