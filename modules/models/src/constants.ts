// The name of a task model is a lowercase slug.
export const TASK_MODEL_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;

// One subject for each provider that was ever connected or refused a key.
export const PROVIDER_SUBJECT_TYPE = 'models.provider';

export const PROVIDER_KINDS = {
  connected: 'models.connected',
  keyRefused: 'models.key-refused',
  disconnected: 'models.disconnected',
  keyTaken: 'models.key-taken',
} as const;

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
