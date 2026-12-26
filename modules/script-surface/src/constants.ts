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
export const CODE_LIMIT_CHARACTERS = 50_000;
export const CALLS_LIMIT = 1000;
export const CALLS_AT_ONCE = 16;
export const PICTURES_LIMIT = 4;
export const SHOW_HELP = `Direct tools show pictures automatically. Scripts return file IDs instead. To attach a picture to the result, use await nixie.scripts.show({ file: fileID }) (up to ${String(PICTURES_LIMIT)} pictures).`;

// The one sandbox that every script replays in.
export const ENGINE_KEY = 'scripts';
