// A request that hears nothing for this long is given up on. An upload can take Google longer to answer.
export const REQUEST_LIMIT_MS = 15_000;

// One more try after the first. When Google stays silent on both, the user is asked about a change, and
// a read ends.
export const TRIES = 2;

// How long Google has to show a change that it made before nixie looks for it.
export const SETTLES_WITHIN_MS = 60_000;

// Past two silent attempts, with the wait and the look after each, so the caller hears how it ended.
export const WAIT_MS = 210_000;

// The account on the card of work that may use only one, while you have several.
export const ONLY_ACCOUNT_WORDS = 'the one Google account that this work may use';

// The property that holds the marks of nixie's latest changes, which only nixie can read.
export const MARKS_KEY = 'nixie';
