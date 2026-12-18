export const SIGN_IN_KINDS = {
  asked: 'models.sign-in-asked',
  started: 'models.sign-in-started',
  accepted: 'models.sign-in-accepted',
  failed: 'models.sign-in-failed',
} as const;

export const EXPIRED_REASON = 'The code expired before anyone approved it. Press Sign in again.';
export const NO_CODE_REASON = 'No code came. Press Sign in again.';

// How long nixie goes on asking for a code that doesn't come.
export const ASKING_MS = 60_000;
