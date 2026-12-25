export const SCRIPT_SUBJECT_TYPE = 'scripts.script';
export const OUTCOME_SUBJECT_TYPE = 'scripts.outcome';

export const SCRIPT_KINDS = {
  started: 'scripts.started',
  fixed: 'scripts.fixed',
  heard: 'scripts.heard',
  reported: 'scripts.reported',
} as const;

export const RUN_OPERATION = 'scripts.run';

// What the model has beside its other tools, and no other surface shows.
export const SURFACE_OPERATIONS: readonly string[] = [
  RUN_OPERATION,
  'scripts.result',
  'scripts.stop',
];

// What the model calls it.
export const EXECUTE_TOOL = 'execute';

// What a script calls that is no action.
export const HELP_FUNCTION = 'scripts.help';
export const SHOW_FUNCTION = 'scripts.show';

// The longest input that the list of functions shows, and the most of an outside server's description.
export const TEXT_LIMIT_CHARACTERS = 400;

// The longest result that the list shows, once it is rough.
export const RESULT_LIMIT_CHARACTERS = 500;
export const CODE_LIMIT_CHARACTERS = 50_000;
export const CALLS_LIMIT = 1000;
export const CALLS_AT_ONCE = 16;
export const PICTURES_LIMIT = 4;

// The one sandbox that every script replays in.
export const ENGINE_KEY = 'scripts';
