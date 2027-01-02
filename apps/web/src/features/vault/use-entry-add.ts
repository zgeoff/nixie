import type { InputOf, OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { RefObject } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import type { OpenPress } from '../../system/act/open-presses.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import type { Press } from '../../system/act/types.ts';
import { usePress } from '../../system/act/use-press.ts';

export interface EntryAdd {
  readonly fields: RefObject<HTMLFieldSetElement | null>;

  // The key of the fields. It changes once nixie has the entry, which empties them.
  readonly round: number;
  readonly press: Press<'vault.add'>;
  readonly onChange: () => void;
  readonly add: UseMutationResult<OutputOf<'vault.add'>, Error, void>;
}

// Adds an entry from its fields, which it empties once nixie has the entry. It reads them as it sends,
// so no value sits in the page's state or in a cache.
export function useEntryAdd(
  readInput: (fields: HTMLFieldSetElement | null) => InputOf<'vault.add'>,
): EntryAdd {
  const queryClient = useQueryClient();

  // An open press holds the entry's secrets, so a change of the fields drops it.
  const [presses] = useState(() => new Map<string, OpenPress>());
  const press = usePress('vault.add', null, presses);
  const fields = useRef<HTMLFieldSetElement>(null);
  const [round, setRound] = useState(0);

  const add = useMutation({
    gcTime: 0,
    mutationFn: () => runForValue(press, readInput(fields.current)),
    onSuccess: () => {
      setRound((past) => past + 1);
    },

    // Not awaited: the save would keep the password until the list had read itself again.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') });
    },
  });

  return {
    fields,
    round,
    press,
    add,
    onChange: () => {
      presses.clear();

      if (add.isSuccess || add.isError) {
        add.reset();
      }
    },
  };
}
