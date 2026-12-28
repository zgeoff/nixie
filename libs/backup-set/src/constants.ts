// The files of one set's folder.
export const SET_FILES = {
  manifest: 'manifest.json',

  // The store without its keys.
  data: 'nixie.db',
  keys: 'keys.db',
  files: 'files',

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

  // nixie's request that the job fetches the newest pair back, and the job's answer to it.
  fetchRequest: 'restore-check',
  fetched: 'restore-check-fetch',
} as const;

// The files of nixie's request and of the job's answer, each in its folder.
export const FETCH_FILES = {
  request: 'request.json',

  // Written last, once the pair is whole or the fetch has failed.
  answer: 'answer.json',

  // The folder of the pair, beside the answer.
  pair: 'pair',
} as const;
