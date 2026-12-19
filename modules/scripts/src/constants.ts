// The longest script, and the most actions one may take.
export const CODE_LIMIT_CHARACTERS = 50_000;
export const ACTION_LIMIT = 1000;

// How many actions of one script run side by side.
export const SIDE_BY_SIDE = 16;

// The lookup that every script has beside nixie's operations.
export const HELP = 'scripts.help';

export const LIMIT_REASONS = {
  time: 'it computed for longer than 1 second',
  memory: 'it took more than 64 MB of memory, or called itself without end',
  result: 'it returned more than 100,000 characters, so return less',
} as const;
