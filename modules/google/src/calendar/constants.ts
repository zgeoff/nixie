// The calendar that every account has.
export const PRIMARY = 'primary';
export const EVENT_SUBJECT_TYPE = 'google.event';
export const CREATE_EFFECT = 'google.calendar-create-event';
export const CHANGE_EFFECT = 'google.calendar-change-event';
export const CANCEL_EFFECT = 'google.calendar-cancel-event';

// A change that Google emails somebody about, whichever tool makes it.
export const INVITE_EFFECT = 'google.calendar-invite';

// Google cuts a private property longer than this, and says nothing.
export const MOST_MARKS_CHARS = 1024;
export const EVENT_GONE = 'Google no longer has this event.';

export const GUESTS_CHANGED =
  'The people whom Google would email are not those that were checked, so nixie changed nothing. Read the event again with calendar_read_event, then ask again.';
