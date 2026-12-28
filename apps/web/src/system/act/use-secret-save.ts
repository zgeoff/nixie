import type { InputOf, OperationName } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { OpenPress } from './open-presses.ts';
import { runOperation } from './run-operation.ts';
import { usePress } from './use-press.ts';

export interface SecretSaveOptions<Name extends OperationName> {
  readonly mutationKey?: readonly unknown[];

  // Told what nixie saved, so the form can empty each field that still holds it. What you typed
  // during the save stays, because nixie does not have it. react-query calls this from the latest
  // render, so the form's state is what its fields hold now.
  readonly onSaved: (saved: InputOf<Name>) => void;

  // reads again what the page shows, after a save that failed too
  readonly refresh: () => Promise<unknown>;
}

// The save of a form that takes a pasted key or token. The page holds the secret no longer than the
// form does: a save and a press that got no answer both go with the form, and earlier once nixie has
// the secret. Until then a press repeated in the form keeps its ID.
export function useSecretSave<Name extends OperationName>(
  name: Name,
  shown: unknown,
  options: SecretSaveOptions<Name>,
) {
  const [presses] = useState(() => new Map<string, OpenPress>());
  const press = usePress(name, shown, presses);

  const save = useMutation({
    ...(options.mutationKey === undefined ? {} : { mutationKey: options.mutationKey }),
    gcTime: 0,
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
    onSuccess: (_, saved) => {
      options.onSaved(saved);
    },

    // Not awaited: the save would keep the secret until the page had read itself again.
    onSettled: () => {
      void options.refresh();
    },
  });

  // Forgets each secret that the form sent, as when you cancel.
  const drop = (): void => {
    presses.clear();
    save.reset();
  };

  return {
    press,
    mutate: (input: InputOf<Name>) => {
      save.mutate(input, { onSuccess: drop });
    },
    drop,

    // Clear the last save without losing the ID of a press that got no answer.
    reset: save.reset,
    isPending: save.isPending,
    error: save.isError ? save.error : null,
  };
}
