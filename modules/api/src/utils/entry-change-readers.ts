import type { Log } from '@heynixie/log/records';
import type { BodyFieldsRequest } from '@heynixie/policy/action';

// Whether the vault entry a call names changed since the call's proposal. A feature that owns such
// calls answers; a call that is not its own is not changed.
export type EntryChangeReader = (
  log: Pick<Log, 'deploymentKey' | 'writer'>,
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
