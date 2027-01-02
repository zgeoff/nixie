// The log records how many events it erased and which subject or event was selected.
export const ERASED_KIND = 'events.erased';

// The tables to keep apart from the rest of a copy. Without their rows, no event's payload
// and no derived attachment can be opened.
export const KEY_TABLES = ['events_keys'] as const;
export const LOG_SEQ = { table: 'events_log' } as const;
