export const WINDOW_SUBJECT_TYPE = 'conversation.window';
export const STOP_SUBJECT_TYPE = 'conversation.stop';
export const STOPPED_KIND = 'conversation.stopped';

export const QUIET_KINDS = {
  armed: 'conversation.quiet-armed',
  cleared: 'conversation.quiet-cleared',
} as const;

// What an operation of the user's says when nothing binds the agent that would answer.
export const UNAVAILABLE =
  'The assistant cannot act now, so nothing was sent. What was said stays readable.';
