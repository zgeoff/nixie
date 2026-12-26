// One outside session: started, joined or only found.
export const SESSION_SUBJECT_TYPE = 'coding.session';
export const SERVICE_SUBJECT_TYPE = 'coding.service';

export const CODING_KINDS = {
  connected: 'coding.connected',
  disconnected: 'coding.disconnected',
  keyRefused: 'coding.key-refused',
  trailRead: 'coding.trail-read',
  found: 'coding.found',
  startBegan: 'coding.start-began',
  startTried: 'coding.start-tried',
  startFailed: 'coding.start-failed',
  bound: 'coding.bound',
  caughtUp: 'coding.caught-up',
  happened: 'coding.happened',
  told: 'coding.told',
  watchSet: 'coding.watch-set',
  wordsKept: 'coding.words-kept',
  steered: 'coding.steered',
  answerDue: 'coding.answer-due',
  messageSent: 'coding.message-sent',
  messageFailed: 'coding.message-failed',
  stopWanted: 'coding.stop-wanted',
  ended: 'coding.ended',
  letGo: 'coding.let-go',
  lost: 'coding.lost',
  closed: 'coding.closed',
} as const;

// What a thread can watch for. An answer and a lost session always reach whoever they are for.
export const WATCHED_EVENTS = [
  'waiting',
  'idle',
  'ended',
  'gone',
  'progress',
  'blocked',
  'decision',
] as const;

// What each event means, in the words the assistant reads.
export const WATCHED_EVENTS_TEXT = [
  'waiting when it needs an answer; idle when it finishes its turn, whoever wrote to it last;',
  'gone when it is out of reach; progress, blocked and decision for its notes;',
  'and ended, whose last reply otherwise waits for your next turn.',
  'An answer to coding_message wakes you whichever events you name.',
].join(' ');

export const DEFAULT_WAKES = {
  started: ['waiting', 'idle', 'blocked', 'decision', 'ended', 'gone'],
  joined: ['waiting', 'ended', 'gone'],
} as const;

export const DEFAULT_TOOL_WAIT_MS = 5000;

// How long a start, a join, a stop, a read and a search wait for the service before the outcome comes
// later.
export const SEND_WAIT_MS = 30_000;

// The service forgets a key after 24 hours, so nixie stops using one an hour sooner.
export const KEY_WINDOW_MS = 23 * 60 * 60_000;
export const NAME_CHARS = 80;
export const BRIEF_CHARS = 8000;
export const INPUT_CHARS = 32_000;

// The most of a session's last reply that goes to the thread as the session ends.
export const END_REPLY_CHARS = 8000;

export const READS_CODING = {
  changesData: false,
  undoable: false,
  destinations: [],
  widensAccess: false,
  uses: [],
  price: 0,
} as const;

export const CHANGES_CODING = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;
