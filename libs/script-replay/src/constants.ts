// How long one replay may compute, how much memory it may take, and how long a result may be.
export const REPLAY_LIMIT_MS = 1000;
export const MEMORY_LIMIT_BYTES = 64 * 1024 * 1024;
export const RESULT_LIMIT_CHARACTERS = 100_000;

// How deep a value that a script gives may nest. Code that walks a value level by level fails at a few
// hundred.
export const NESTING_LIMIT = 100;
