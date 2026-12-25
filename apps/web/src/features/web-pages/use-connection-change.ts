import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import type { Connection } from './types.ts';

// One button of the page that changes the key, which then reads the page again. shown is what the page
// shows of the key.
export function useConnectionChange<Name extends 'web.connect' | 'web.disconnect'>(
  name: Name,
  shown: Connection,
  onDone: () => void,
) {
  const press = usePress(name, shown);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
    onSuccess: onDone,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('web.connection') }),
  });

  return {
    press,
    mutate: change.mutate,
    reset: change.reset,
    isPending: change.isPending,
    error: change.isError ? change.error : null,
  };
}
