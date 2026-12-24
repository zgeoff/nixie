export const KEYS_SUBJECT_TYPE = 'notifications.keys';
export const BROWSER_SUBJECT_TYPE = 'notifications.browser';

// One decision to tell your browsers of a count, or one ring.
export const NOTICE_SUBJECT_TYPE = 'notifications.notice';
export const NOTIFICATIONS_PAGE = '/notifications';

// A page on screen says so once a minute, and nixie counts each word of it for this long.
export const SHOWN_COUNTS_SECONDS = 90;
export const DAY_SECONDS = 86_400;

// It changes only what nixie keeps for one browser, and you can change it back.
export const CHANGES_OWN_DATA = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;
