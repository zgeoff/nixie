import type { InputOf, OperationName } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';

// One button of the page that changes something, which then reads the page again. shown is what the
// page shows of the thing, as models.read answered it.
export function useModelsChange<Name extends OperationName>(
  name: Name,
  shown: unknown,
  onDone: () => void,
) {
  const press = usePress(name, shown);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('models.read') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('models.list') }),
      ]);

      onDone();
    },
  });

  return {
    press,
    mutate: change.mutate,
    isPending: change.isPending,
    isError: change.isError,
    error: change.error,
  };
}
