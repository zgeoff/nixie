import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';

// The button that sets an allowance, which then reads the page again. shown is the allowance that the
// page shows.
export function useSpendingChange(shown: number | null) {
  const press = usePress('spending.set-allowance', shown);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (input: InputOf<'spending.set-allowance'>) => runOperation(press, input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('spending.read') }),
  });

  return {
    press,
    mutate: change.mutate,
    isPending: change.isPending,
    error: change.isError ? change.error : null,
  };
}
