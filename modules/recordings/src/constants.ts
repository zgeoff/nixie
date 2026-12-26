export const LISTENER_SUBJECT_TYPE = 'recordings.listener';

export const LISTENER_KINDS = {
  connected: 'recordings.connected',
  disconnected: 'recordings.disconnected',
} as const;

export const MOST_RECORDING_BYTES = 50 * 1024 * 1024;
export const MOST_RECORDING_SECONDS = 20 * 60;
export const MOST_QUESTION_CHARS = 2000;

// The listener ends its own work at 240 seconds and may take 10 more to clean up. The limit of the send
// comes after that, and the caller still waits then, so it hears that no answer came.
export const ASK_TIME_LIMIT_MS = 270_000;
export const ASK_WAIT_MS = 280_000;
