interface RenamedTool {
  readonly kind: 'renamed';
  readonly operation: string;
}

// v1's tools for Google, each with the operation that does its work, so that a task keeps them.
export const V1_GOOGLE_TOOL_NAMES: Readonly<Record<string, RenamedTool>> = {
  'connection.list': { kind: 'renamed', operation: 'google.list-accounts' },
  'gmail.search': { kind: 'renamed', operation: 'google.mail-search' },
  'gmail.read': { kind: 'renamed', operation: 'google.mail-read' },
  'gmail.read_attachment': { kind: 'renamed', operation: 'google.mail-read-attachment' },
  'gmail.label': { kind: 'renamed', operation: 'google.mail-label' },
  'gmail.draft': { kind: 'renamed', operation: 'google.mail-draft' },
  'gmail.send': { kind: 'renamed', operation: 'google.mail-send' },
  'gmail.reply': { kind: 'renamed', operation: 'google.mail-reply' },
  'gmail.send_draft': { kind: 'renamed', operation: 'google.mail-send-draft' },
  'gmail.wake_set': { kind: 'renamed', operation: 'threads.wait' },
  'gmail.wake_list': { kind: 'renamed', operation: 'threads.list-waits' },
  'gmail.wake_cancel': { kind: 'renamed', operation: 'threads.stop-wait' },
  'calendar.list_calendars': { kind: 'renamed', operation: 'google.calendar-list' },
  'calendar.list_events': { kind: 'renamed', operation: 'google.calendar-list-events' },
  'calendar.read_event': { kind: 'renamed', operation: 'google.calendar-read-event' },
  'calendar.create_event': { kind: 'renamed', operation: 'google.calendar-create-event' },
  'calendar.create_event_with_guests': {
    kind: 'renamed',
    operation: 'google.calendar-create-event',
  },
  'calendar.change_event': { kind: 'renamed', operation: 'google.calendar-change-event' },
  'calendar.change_event_with_guests': {
    kind: 'renamed',
    operation: 'google.calendar-change-event',
  },
  'calendar.cancel_event': { kind: 'renamed', operation: 'google.calendar-cancel-event' },
  'calendar.cancel_event_with_guests': {
    kind: 'renamed',
    operation: 'google.calendar-cancel-event',
  },
  'calendar.respond': { kind: 'renamed', operation: 'google.calendar-respond' },
  'drive.search': { kind: 'renamed', operation: 'google.drive-search' },
  'drive.read': { kind: 'renamed', operation: 'google.drive-read' },
  'drive.create': { kind: 'renamed', operation: 'google.drive-create' },
  'drive.change': { kind: 'renamed', operation: 'google.drive-change' },
  'drive.trash': { kind: 'renamed', operation: 'google.drive-trash' },
};
