export const KEYS_SUBJECT_TYPE = 'notifications.keys';
export const BROWSER_SUBJECT_TYPE = 'notifications.browser';

// One decision to tell your browsers of what waits, one message or one ring.
export const NOTICE_SUBJECT_TYPE = 'notifications.notice';

// Where a tap on a notice of what waits goes.
export const APPROVALS_PAGE = '/approvals';

// Where a tap on a message goes.
export const CONVERSATION_PAGE = '/';

// It changes only what nixie keeps for one browser, and you can change it back.
export const CHANGES_OWN_DATA = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;
