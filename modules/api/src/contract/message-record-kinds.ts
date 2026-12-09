import type { RecordKind } from '@heynixie/log/records';

const ownKinds: ReadonlySet<RecordKind> = new Set(['owner_message', 'model.reply']);

let added: readonly RecordKind[] = [];

// The kinds whose text a record carries to the client as a message: the user's and the model's, and
// those a feature adds. The server sets the added list at the start of each server, before any part
// starts. A feature that is off adds none.
export const messageRecordKinds = {
  set: (kinds: readonly RecordKind[]): void => {
    added = kinds;
  },
  list: (): readonly RecordKind[] => added,
  has: (kind: RecordKind): boolean => ownKinds.has(kind) || added.includes(kind),
};
