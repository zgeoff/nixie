export const SESSION_SHORT_ID_PREFIX = 'cse';

export const CODING_TABLES = [
  'coding_sessions',
  'coding_session_ids',
  'coding_start_cursors',
] as const;

// v1 names the source of a coding service's events after the service.
export const V1_SOURCE_PREFIX = 'coding:';

// v1 kept no machine for a session that it joined.
export const UNKNOWN_TARGET = 'unknown';

// What nixie calls a session whose name is gone.
export const NO_NAME = 'a session with no name';
