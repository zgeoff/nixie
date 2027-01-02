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

      // react-query tells the page of a read a task later. A dialog that closed before it would hand
      // the focus back to a row that is about to go.
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

      onDone();
    },
  });

  return {
    press,
    mutate: change.mutate,
    reset: change.reset,
    isPending: change.isPending,

    // Nothing may close the dialog while nixie or the passkey sheet has the press. One that waits for
    // another press of the user's can still be left.
    isBusy: change.isPending && press.openSheet === null,
    error: change.error,
  };
}
