// A request that hears nothing for this long is given up on. An upload can take Google longer to answer.
export const REQUEST_LIMIT_MS = 15_000;

// One more try after the first. When Google stays silent on both, the user is asked about a change, and
// a read ends.
export const TRIES = 2;

// Past two attempts of up to three silent requests, and the half minute between them, so the caller
// hears how it ended.
export const WAIT_MS = 150_000;
export const RETRY_WINDOW_MS = 7 * 24 * 60 * 60_000;

// The property that holds the marks of nixie's latest changes, which only nixie can read.
export const MARKS_KEY = 'nixie';
