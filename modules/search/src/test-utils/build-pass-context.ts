import type { EventLog } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import type { PassContext } from '../types.ts';

// The transactions a feature worker's pass gets, over the log's derived attachments, so search's
// tests run its worker without a host.
export function buildPassContext(
  store: Pick<Store, 'withReadTransaction' | 'withWriteTransaction'>,
  derived: EventLog['derived'],
): Pick<PassContext, 'read' | 'write'> {
  return {
    read: (work) =>
      store.withReadTransaction((tx) =>
        work({ derived: { read: (eventID, name) => derived.read(tx, eventID, name) } }),
      ),
    write: (work) =>
      store.withWriteTransaction((tx) =>
        work({
          derived: { put: (draft) => derived.put(tx, draft) },
          afterCommit: (hook) => {
            tx.queueCommitHook(hook);
          },
        }),
      ),
  };
}
