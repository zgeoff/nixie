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

export const ADD_ITEM_KEY = ['vault.add'] as const;

export interface EntryAdd {
  readonly form: RefObject<HTMLFormElement | null>;
  readonly press: Press<'vault.add'>;
  readonly onChange: () => void;
  readonly add: UseMutationResult<OutputOf<'vault.add'>, Error, void>;
}

// Adds an entry from a form, which it empties once nixie has the entry. It reads the form as it sends,
// so no value sits in the page's state or in a cache.
export function useEntryAdd(
  readInput: (form: HTMLFormElement | null) => InputOf<'vault.add'>,
): EntryAdd {
  const queryClient = useQueryClient();

  // An open press holds the entry's secrets, so a change of the form drops it.
  const [presses] = useState(() => new Map<string, OpenPress>());
  const press = usePress('vault.add', null, presses);
  const form = useRef<HTMLFormElement>(null);

  const add = useMutation({
    gcTime: 0,
    mutationKey: ADD_ITEM_KEY,
    mutationFn: () => {
      const input = readInput(form.current);

      return runForValue(press, input);
    },
    onSuccess: () => {
      form.current?.reset();
    },

    // Not awaited: the save would keep the password until the list had read itself again.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') });
    },
  });

  return {
    form,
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
