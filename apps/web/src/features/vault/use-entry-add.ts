import type { InputOf, OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { useRef } from 'react';
import type { RefObject } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import type { Press } from '../../system/act/types.ts';
import { useSecretPress } from '../../system/act/use-secret-press.ts';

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
  const press = useSecretPress('vault.add', () => crypto.randomUUID());
  const form = useRef<HTMLFormElement>(null);

  const add = useMutation({
    mutationFn: () => {
      const input = readInput(form.current);

      return runForValue(press, input);
    },
    onSuccess: () => {
      form.current?.reset();
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') }),
  });

  return { form, press, add, onChange: press.reset };
}
