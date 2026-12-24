export const SCRIPT_SUBJECT_TYPE = 'scripts.script';
export const OUTCOME_SUBJECT_TYPE = 'scripts.outcome';

export const SCRIPT_KINDS = {
  started: 'scripts.started',
  fixed: 'scripts.fixed',
  heard: 'scripts.heard',
  reported: 'scripts.reported',
} as const;

export const RUN_OPERATION = 'scripts.run';

// What the model calls it.
export const EXECUTE_TOOL = 'execute';

// What a script calls that is no action.
export const HELP_FUNCTION = 'scripts.help';
export const SHOW_FUNCTION = 'scripts.show';
export const CODE_LIMIT_CHARACTERS = 50_000;
export const CALLS_LIMIT = 1000;
export const CALLS_AT_ONCE = 16;
export const PICTURES_LIMIT = 4;

// The one sandbox that every script replays in.
export const ENGINE_KEY = 'scripts';

// How a script ends once an answer to one of its calls was forgotten.
export const ANSWER_FORGOTTEN = {
  state: 'stopped',
  why: 'something it relied on was forgotten',
} as const;

// How a script ends whose turn the user interrupted.
export const INTERRUPTED = {
  state: 'stopped',
  why: 'the user interrupted the turn that ran it',
} as const;
