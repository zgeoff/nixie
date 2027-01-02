// How often a check runs that names no interval of its own.
export const DEFAULT_EVERY_MS = 30_000;

// How long each check has to report an issue that a later try can fix before it opens. Most failures
// clear on a later try.
export const OPEN_AFTER_MS = 10 * 60_000;
export const ISSUE_SUBJECT_TYPE = 'health.issue';

export const ISSUE_KINDS = {
  opened: 'health.issue-opened',
  changed: 'health.issue-changed',
  closed: 'health.issue-closed',
} as const;

// The key of the issue that a part is itself, once its check keeps failing.
export const CHECK_ISSUE_KEY = 'check';
