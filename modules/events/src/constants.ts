// The log records how many events it erased and which subject or event was selected.
export const ERASED_KIND = 'events.erased';

// The tables to keep apart from the rest of a copy. Without their rows, nothing sealed can be opened.
export const KEY_TABLES = ['events_keys'] as const;

// The table that holds the log.
export const LOG_SEQ = { table: 'events_log' } as const;
