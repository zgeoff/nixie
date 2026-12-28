export const MESSAGE_PREFIX = 'nixie.unsent.message.';
export const DISCARDS_KEY = 'nixie.unsent.discards';

// what the newest posts of every tab became, so each tab still shows a message another one posted
export const POSTED_KEY = 'nixie.unsent.posted';
export const KEPT_POSTS = 20;

// the session that signed out last, which tells its other tabs to end
export const SIGNED_OUT_KEY = 'nixie.unsent.signed-out';

// What the kernel says of an action whose record it no longer holds, word for word.
export const FORGOTTEN_REASON = 'the record of this action was forgotten';

export const LOST_REASONS: readonly string[] = [
  'the result of this action expired: it is old enough that it was removed, which is no error',
  'the record of this action is missing',
  'the record of this action is damaged',
  'the record of this action is unreadable',
];
