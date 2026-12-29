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
    onSuccess: onDone,
    onSettled: () => client.invalidateQueries({ queryKey: buildOperationKey('agents.list') }),
  });

  const waitsForApproval =
    change.error instanceof ActionFailureError && change.error.result.kind === 'asked';

  return {
    press,
    mutate: change.mutate,
    isPending: change.isPending,
    waitsForApproval,
    error: waitsForApproval ? null : change.error,
  };
}
