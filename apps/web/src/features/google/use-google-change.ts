import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';

type GoogleChange =
  | 'google.set-client'
  | 'google.remove-client'
  | 'google.turn-off'
  | 'google.turn-on';

// One button of the page that changes something, which then reads the page again. shown is what the
// page shows of the thing, as nixie answered it. The button gives no input as it is pressed, because
// the query library would keep it for minutes, and one input holds a secret.
export function useGoogleChange<Name extends GoogleChange>(
  name: Name,
  shown: unknown,
  input: InputOf<Name>,
) {
  const press = usePress(name, shown);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: () => runOperation(press, input),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('google.read-setup') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('google.list-accounts') }),
      ]),
  });

  return {
    press,
    mutate: change.mutate,
    reset: change.reset,
    isPending: change.isPending,
    error: change.isError ? change.error : null,
  };
}
