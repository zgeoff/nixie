import type { RecordKind } from '@heynixie/log/records';

// The kinds whose text a record carries as a message. A line that a call's speech layer said is one,
// so the call screen can caption it.
export const messageRecordKinds: ReadonlySet<RecordKind> = new Set([
  'owner_message',
  'model.reply',
  'call.spoke',
]);
