import type { Impact } from '@heynixie/kernel';

// Constants, with no config key.
export const CODE_RUN_LIMITS = {
  // the program, from its start to its exit
  wallTimeMs: 60_000,

  // the call up to the end of its work: create, copy in, the program, copy out
  callMs: 120_000,

  // per stream, in the result's text
  shownStreamBytes: 32 * 1024,

  // the program and every input together, skills too
  inputBytes: 64 * 1024 * 1024,
  inputFiles: 50,
  inputSkills: 10,
  programCharacters: 100_000,
  pathCharacters: 200,
  outputFiles: 50,

  // every file under out/
  outputBytes: 20 * 1024 * 1024,

  // in one host process, counting a sandbox whose destroy failed until a retry destroys it
  runsAtOnce: 2,

  // the pictures of one result that the assistant sees
  shownPictures: 4,

  // how long a finished run waits for its sandbox to go before it answers, on top of the call's own
  // time; the service goes on destroying it after
  destroyWaitMs: 60_000,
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
export const SKILLS_DIRECTORY = '/skills';

// The code image's unprivileged user, which the program runs as
export const CODE_USER_ID = 1000;

export const CODE_KINDS = {
  ran: 'code.ran',

  // a run copied once from an earlier system's history, never run again
  runImported: 'code.run-imported',
  fileSent: 'code.file-sent',
} as const;

export const RUN_SUBJECT_TYPE = 'code.run';
export const RUN_SHORT_ID_PREFIX = 'exe';

// One sending of a file to the user.
export const SEND_SUBJECT_TYPE = 'code.send';
export const SEND_SHORT_ID_PREFIX = 'snt';
export const CODE_RUN_SANDBOX_LIMITS = { vcpus: 1, memoryMiB: 512, diskMiB: 1024 } as const;

// A run and each file it wrote stay inside nixie, and the user can forget them.
export const KEEPS_RUN: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_SENT: Impact = { ...KEEPS_RUN, changesData: false };
export const ERASES_RUN: Impact = { ...KEEPS_RUN, undoable: false };
