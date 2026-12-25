import type { InputOf, OperationName } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';

// One button of the Calls page that changes something, which then reads the page again. shown is what
// the page shows of the thing, as calls.read answered it.
export function useCallsChange<Name extends OperationName>(name: Name, shown: unknown) {
  const press = usePress(name, shown);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runForValue(press, input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('calls.read') }),
  });

  return { press, change };
}
