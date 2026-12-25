import type { LinkedRecord } from './types.ts';

const names: ReadonlyMap<string, string> = new Map([
  ['notebook.note', 'a note'],
  ['threads.message', 'a message'],
  ['threads.thread', 'a conversation'],
  ['files.file', 'a file'],
  ['kernel.action', 'a tool use'],
]);

// What kind of record a link points at, for one with no title to show.
export function formatRecordKind(type: string, linkedRecords: readonly LinkedRecord[]): string {
  return (
    names.get(type) ?? linkedRecords.find((record) => record.type === type)?.words ?? 'a record'
  );
}
