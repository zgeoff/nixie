import type { Impact } from '@heynixie/kernel';

// Constants, with no config key.
export const CODE_RUN_LIMITS = {
  // the program, from its start to its exit
  wallTimeMs: 60_000,

  // the whole call: create, copy in, the program, copy out, destroy
  callMs: 120_000,

  // per stream, in the result's text
  shownStreamBytes: 32 * 1024,

  // the program and every input file together
  inputBytes: 64 * 1024 * 1024,
  inputFiles: 50,
  programCharacters: 100_000,
  pathCharacters: 200,
  outputFiles: 50,

  // every file under out/
  outputBytes: 20 * 1024 * 1024,

  // in one host process
  runsAtOnce: 2,

  // one destroy attempt's limit, and the wait before the next after one fails
  destroyRetryMs: 60_000,

  // how long a call past its limit keeps its slot while its late sandbox goes; past it, the next
  // start's removal of the owner's sandboxes takes what is left
  cleanupMs: 600_000,
} as const;

export const CODE_RUN_MESSAGES = {
  runsAtOnce:
    '2 code runs are in progress, which is the most at once. Call again when one has returned.',
  startFailed: 'nixie could not start the code sandbox. A second call starts a new one.',
  noImage: 'nixie has no code image here, so it runs no code. Another call gets the same answer.',
  callTimeout: 'The code run took more than 120 s, so nixie stopped it.',
  runFailed: 'nixie could not finish the code run in its sandbox. A second call starts a new one.',
  stopped: 'nixie stopped before the code run ended, so it kept nothing from it.',
} as const;

export const WORK_DIRECTORY = '/work';

// The code image's unprivileged user, which the program runs as
export const CODE_USER_ID = 1000;

export const CODE_KINDS = {
  ran: 'code.ran',
  fileWritten: 'code.file-written',
  fileSent: 'code.file-sent',

  // a run, file and send copied once from an earlier system's history, never delivered again
  runImported: 'code.run-imported',
  fileImported: 'code.file-imported',
  sendImported: 'code.send-imported',
} as const;

export const RUN_SUBJECT_TYPE = 'code.run';
export const FILE_SUBJECT_TYPE = 'code.file';

// the owner label of every code run's sandbox, so a start removes what a crash left
export const CODE_RUN_OWNER = 'code-run';
export const CODE_RUN_SANDBOX_LIMITS = { vcpus: 1, memoryMiB: 512, diskMiB: 1024 } as const;

// A run and each file it wrote stay inside nixie, and the owner can forget them.
export const KEEPS_RUN: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_FILE: Impact = { ...KEEPS_RUN, changesData: false };
export const ERASES_RUN: Impact = { ...KEEPS_RUN, undoable: false };
