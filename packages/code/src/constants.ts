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
} as const;

export const WORK_DIRECTORY = '/work';

// The code image's unprivileged user, which the program runs as
export const CODE_USER_ID = 1000;
