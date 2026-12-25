// The name of a task model is a lowercase slug.
export const TASK_MODEL_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

// A smaller number is a slip, such as 256 for 256,000.
export const LEAST_MODEL_WINDOW = 1000;

// The instructions and the tools leave room for the work in this many.
export const LEAST_CONTEXT_WINDOW = 50_000;

// With this much, in base64, a request takes most of the memory of the sandbox it is sent from.
export const MOST_PICTURE_BYTES = 24 * 1024 * 1024;

// Enough to act on after a week away.
export const DEFAULT_WARN_DAYS = 14;

// One subject for each provider that was ever connected or refused a key.
export const PROVIDER_SUBJECT_TYPE = 'models.provider';

export const PROVIDER_KINDS = {
  connected: 'models.connected',
  keyRefused: 'models.key-refused',
  disconnected: 'models.disconnected',
  keyTaken: 'models.key-taken',
  capReached: 'models.cap-reached',
  capEnded: 'models.cap-ended',
} as const;

// One subject for each try to sign in with a code, so what it seals can be dropped once it ends.
export const SIGN_IN_SUBJECT_TYPE = 'models.sign-in';

export const SIGN_IN_KINDS = {
  asked: 'models.connect-asked',
  started: 'models.connect-started',
  failed: 'models.connect-failed',
} as const;

// A provider's own fault can look like a bad key, so a refused one is tried again after this long.
export const REFUSAL_STANDS_MS = 60 * 60_000;

export const CHANGES_MODELS = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

export const READS_MODELS = {
  changesData: false,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;
