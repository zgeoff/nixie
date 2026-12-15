import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNixieClient } from '../utils/use-nixie-client';
import { describePasskeyError } from './describe-passkey-error';
import type { AddedPasskey, PasskeyAddInput } from './write-passkey-add';
import { writePasskeyAdd } from './write-passkey-add';

export interface PasskeyAdder {
  readonly add: (input: PasskeyAddInput) => void;
  readonly isPending: boolean;
  readonly message: string | null;

  // the passkey that the last add made, or null before one succeeds
  readonly added: AddedPasskey | null;
}

// Adds one passkey, and with it the passkey's copy of the vault lock key where the add can give one.
export function useAddPasskey(): PasskeyAdder {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (input: PasskeyAddInput) => writePasskeyAdd(nixie.client, input),
    onSuccess: () => {
      globalThis.dispatchEvent(new Event('nixie-session-changed'));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.passkeys.key() }),
  });

  return {
    add: (input) => {
      mutation.mutate(input);
    },
    isPending: mutation.isPending,
    added: mutation.data ?? null,
    message: mutation.isError ? describePasskeyError(mutation.error) : null,
  };
}
