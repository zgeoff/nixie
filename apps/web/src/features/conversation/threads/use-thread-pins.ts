import { useQuery, useQueryClient } from '@tanstack/react-query';
import { use, useEffect, useState } from 'react';
import invariant from 'tiny-invariant';
import { YouContext } from '../../../system/actors/you-context.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { ThreadID } from '../types.ts';

export function useThreadPins() {
  const storage = useNixieClient().storage;
  const you = use(YouContext);

  invariant(you, 'render thread pins inside the signed-in app');

  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const prefix = `nixie:thread-pin:${encodeURIComponent(you.id)}:`;

  // One key per pin keeps edits in different tabs independent. Never save subjects, which
  // can include words the user later forgets.
  const readPins = (): readonly ThreadID[] =>
    storage
      .listKeys(prefix)
      .map((key) => key.slice(prefix.length))
      .filter((id) => id !== '' && id !== CONVERSATION_THREAD_ID);

  const pins = useQuery({
    queryKey: [prefix],
    queryFn: readPins,
    initialData: readPins,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });

  useEffect(
    () =>
      storage.subscribe(() => {
        void queryClient.invalidateQueries({ queryKey: [prefix] });
      }),
    [prefix, queryClient, storage],
  );

  const updatePin = (threadID: ThreadID, isPinned: boolean): void => {
    const key = prefix + threadID;

    if (isPinned) {
      storage.write(key, '1');
    } else {
      storage.remove(key);
    }

    const next = readPins();

    const failure =
      next.includes(threadID) === isPinned ? null : 'Allow storage in this browser to change pins.';

    setError(failure);

    queryClient.setQueryData([prefix], next);
  };

  return { ids: pins.data, error, updatePin };
}
