import type { BodyFieldsRequest } from '@heynixie/policy/action';
import type { ProposalKindHandler } from '@heynixie/proposals';

// Whether the vault entry a call names changed since the call's proposal. A feature that owns such
// calls answers; a call that is not its own is not changed. It reads through the handle it gets, which
// may be a write transaction that a read on any other handle would wait on.
export type EntryChangeReader = (
  db: Parameters<ProposalKindHandler['readBodies']>[0],
  request: BodyFieldsRequest,
) => Promise<boolean>;

let added: readonly EntryChangeReader[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const entryChangeReaders = {
  set: (readers: readonly EntryChangeReader[]): void => {
    added = readers;
  },
  list: (): readonly EntryChangeReader[] => added,
};
