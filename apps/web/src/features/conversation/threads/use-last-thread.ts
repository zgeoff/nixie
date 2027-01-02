import { use, useCallback } from 'react';
import invariant from 'tiny-invariant';
import { YouContext } from '../../../system/actors/you-context.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { ThreadID } from '../types.ts';

export interface LastThread {
  readonly read: () => ThreadID | null;
  readonly write: (id: ThreadID) => void;
  readonly clear: () => void;
}

// The thread last open on this device, for each signed-in user. Holds its ID alone, because a
// subject can hold words the user later forgets.
export function useLastThread(): LastThread {
  const storage = useNixieClient().storage;
  const you = use(YouContext);

  invariant(you, 'read the last thread inside the signed-in app');

  const key = `nixie:last-thread:${encodeURIComponent(you.id)}`;
  const read = useCallback(() => storage.read(key), [key, storage]);

  const write = useCallback(
    (id: ThreadID) => {
      storage.write(key, id);
    },
    [key, storage],
  );

  const clear = useCallback(() => {
    storage.remove(key);
  }, [key, storage]);

  return { read, write, clear };
}
