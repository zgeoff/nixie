import type { InputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useGoogleRefresh } from './use-google-refresh.ts';

type GoogleChange = 'google.remove-client' | 'google.turn-off' | 'google.turn-on';

// One button of the page that changes something, which then reads the page again. shown is what the
// page shows of the thing, as nixie answered it.
export function useGoogleChange<Name extends GoogleChange>(name: Name, shown: unknown) {
  const press = usePress(name, shown);
  const refresh = useGoogleRefresh();

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
    onSettled: refresh,
  });

  return {
    press,
    mutate: change.mutate,
    reset: change.reset,
    isPending: change.isPending,
    error: change.isError ? change.error : null,
  };
}
