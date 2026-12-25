import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';

// One button of the page that changes a setting, which then reads the page again. shown is what the
// page shows of the setting.
export function useSpendingChange<Name extends 'spending.set-allowance' | 'spending.show-in'>(
  name: Name,
  shown: unknown,
) {
  const press = usePress(name, shown);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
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
