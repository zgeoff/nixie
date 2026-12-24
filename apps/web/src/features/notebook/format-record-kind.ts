const names: ReadonlyMap<string, string> = new Map([
  ['notebook.note', 'a note'],
  ['memory.item', 'a memory'],
  ['threads.message', 'a message'],
  ['threads.thread', 'a conversation'],
  ['tasks.task', 'a task'],
  ['reminders.reminder', 'a reminder'],
  ['files.file', 'a file'],
  ['history.record', 'a record from before'],
]);

// What kind of record a link points at, for one with no title to show.
export function formatRecordKind(type: string): string {
  return names.get(type) ?? 'a record';
}
