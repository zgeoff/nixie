import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { OpenPress } from './open-presses.ts';
import type { ActDone } from './read-done.ts';
import { runOperation } from './run-operation.ts';
import { usePress } from './use-press.ts';

export interface SecretSaveOptions<Name extends OperationName> {
  readonly mutationKey?: readonly unknown[];

  // Told what nixie saved, unless you typed another secret during the save. react-query calls this
  // from the latest render, so the form's state is what its other fields hold now.
  readonly onSaved?: (saved: InputOf<Name>, result: ActDone<OutputOf<Name>>) => void;

  // reads again what the page shows, after a save that failed too
  readonly refresh: () => Promise<unknown>;
}

interface SecretSave<Name extends OperationName> {
  readonly input: InputOf<Name>;
  readonly typed: string;
}

// The save of a form that takes a pasted key or token. It empties the secret's field once nixie has
// the secret, and keeps one you typed during the save. A press that got no answer keeps its ID, and
// its secret, no longer than the form stays.
export function useSecretSave<Name extends OperationName>(
  name: Name,
  shown: unknown,
  options: SecretSaveOptions<Name>,
) {
  const [presses] = useState(() => new Map<string, OpenPress>());
  const press = usePress(name, shown, presses);
  const [secret, setSecret] = useState('');

  const save = useMutation({
    ...(options.mutationKey === undefined ? {} : { mutationKey: options.mutationKey }),
    gcTime: 0,
    mutationFn: (started: SecretSave<Name>) => runOperation(press, started.input),
    onSuccess: (result, saved) => {
      if (secret.trim() === saved.typed.trim()) {
        setSecret('');
        options.onSaved?.(saved.input, result);
      }
    },

    // Not awaited: the save would keep the secret until the page had read itself again.
    onSettled: () => {
      void options.refresh();
    },
  });

  const forgetSent = (): void => {
    presses.clear();
    save.reset();
  };

  return {
    press,
    secret,
    setSecret,
    mutate: (input: InputOf<Name>) => {
      save.mutate({ input, typed: secret }, { onSuccess: forgetSent });
    },

    // Forgets the secret that the form holds and each one it sent, as when you cancel.
    drop: () => {
      setSecret('');
      forgetSent();
    },

    // Clear the last save without losing the ID of a press that got no answer.
    reset: save.reset,
    isPending: save.isPending,
    error: save.isError ? save.error : null,
  };
}
