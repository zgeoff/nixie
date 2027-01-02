import type { InputOf, OperationName } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';

export function useAgentChange<Name extends OperationName>(
  name: Name,
  shown: unknown,
  onDone: () => void,
) {
  const press = usePress(name, shown);
  const client = useQueryClient();

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
    onError: () => client.invalidateQueries({ queryKey: buildOperationKey('agents.list') }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: buildOperationKey('agents.list') });

      // react-query tells the page of a read a task later. A dialog that closed before it would hand
      // the focus back to a row that is about to go.
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

      onDone();
    },
  });

  const error = change.error;

  const questionID =
    error instanceof ActionFailureError && error.result.kind === 'asked'
      ? error.result.questionID
      : null;

  return {
    press,
    mutate: change.mutate,
    isPending: change.isPending,

    // Nothing may close the dialog while nixie or the passkey sheet has the press. One that waits for
    // another press of the user's can still be left.
    isBusy: change.isPending && press.openSheet === null,
    questionID,
    error: questionID === null ? error : null,
  };
}
