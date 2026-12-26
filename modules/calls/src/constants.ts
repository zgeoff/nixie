export const CALL_SUBJECT_TYPE = 'calls.call';
export const SPEECH_SUBJECT_TYPE = 'calls.speech';

// What the ID of a call's thread starts with.
export const CALL_THREADS = 'calls/';

export const CALL_KINDS = {
  opened: 'calls.opened',
  answered: 'calls.answered',
  connected: 'calls.connected',
  minuteStarted: 'calls.minute-started',
  ended: 'calls.ended',
} as const;

export const KEY_CHANGED = 'calls.key-changed';
export const TOOL_USED = 'calls.tool-used';
export const CALL_ENDS = ['you', 'nixie', 'missed', 'declined', 'dropped'] as const;
export const HOUR_MS = 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;

// How long a call waits for its browser, and for the speech service, before it ends as dropped.
export const BROWSER_WAIT_MS = 30_000;
export const SPEECH_WAIT_MS = 30_000;
export const REOPEN_EVERY_MS = 2000;
export const TICK_MS = 1000;

// A goodbye ends the call this long after it has played, and within the longer time in any case.
export const AFTER_GOODBYE_MS = 2000;
export const LONGEST_GOODBYE_MS = 15_000;
export const MOST_REQUESTS = 16;
export const MOST_TOOL_REPLIES = 5;
export const MOST_RESULT_CHARS = 32_000;
export const TAKE_RESULTS_MS = 5000;
export const CONTEXT_LINES = 40;
export const CONTEXT_CHARS = 24_000;

// The transcript that a summary is drawn from, and the most that one line of it takes.
export const TRANSCRIPT_CHARS = 32_000;
export const MOST_LINE_CHARS = 8000;

// A browser that has left this much unread gets no more until it has taken some. The connection is
// cut off only at four times as much.
export const HELD_BACK_BYTES = 1024 * 1024;
export const MOST_WAITING_BYTES = 4 * 1024 * 1024;
export const HOLD_BACK_MS = 100;
export const CALLS_PER_PAGE = 20;

// What the user picks a model for, as the app names it.
export const SUMMARY_ROLE = 'call-summary';
