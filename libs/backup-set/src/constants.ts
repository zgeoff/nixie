// The files of one set's folder.
export const SET_FILES = {
  manifest: 'manifest.json',

  // The store without its keys.
  data: 'nixie.db',
  keys: 'keys.db',

  // Written last, once the rest is on the disk, so a set without it was cut short.
  complete: 'complete',

  // Written by the job.
  receipt: 'receipt.json',
} as const;

// What nixie and the job keep beside the sets, in the folder they share.
export const SHARED_FILES = {
  floor: 'floor.json',

  // Held as a lock on the open file, so the file being there means nothing.
  lock: 'job.lock',
} as const;
