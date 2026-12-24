import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';

// One button of the settings, which then reads them again. shown is what the page shows of the
// setting, as images.read-settings answered it.
export function useImagesChange<
  Name extends 'images.change-settings' | 'images.connect' | 'images.disconnect',
>(name: Name, shown: unknown) {
  const press = usePress(name, shown);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('images.read-settings') }),
  });

  return {
    press,
    run: change.mutate,
    isPending: change.isPending,
    isDone: change.isSuccess,
    error: change.isError ? change.error : null,
  };
}
