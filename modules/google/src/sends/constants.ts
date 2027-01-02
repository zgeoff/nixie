// A request that hears nothing for this long is given up on. An upload can take Google longer to answer.
export const REQUEST_LIMIT_MS = 15_000;

// The same for a read, whose answer can be a whole attachment.
export const READ_LIMIT_MS = 20_000;

// The longest wait that Google may ask of a mail read with whoever asked still waiting.
export const LONGEST_MAIL_WAIT_MS = 30_000;

// One more try after the first, for a read whose caller still waits.
export const READ_TRIES = 2;

// The most tries of a change, with nixie's usual waits between them. A limit of Google's can use them all.
export const CHANGE_TRIES = 5;

// How long Google has to show a change that it made before nixie looks for it.
export const SETTLES_WITHIN_MS = 60_000;

// Past two silent attempts, with the wait and the look after each, so the caller hears how it ended.
export const WAIT_MS = 210_000;

// The account on the card of work that may use only one, while you have several.
export const ONLY_ACCOUNT_WORDS = 'the one Google account that this work may use';

// The property that holds the marks of nixie's latest changes, which only nixie can read.
export const MARKS_KEY = 'nixie';
