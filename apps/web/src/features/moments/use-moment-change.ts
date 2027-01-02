import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import type { Press } from '../../system/act/types.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';

type ChangeName =
  | 'moments.edit'
  | 'moments.note'
  | 'moments.remove-reflection'
  | 'moments.link'
  | 'moments.unlink';

export interface MomentChange<Name extends ChangeName> {
  readonly send: (input: InputOf<Name>) => void;
  readonly press: Press<Name>;

  // while it runs, and while the page may show an older moment
  readonly isOff: boolean;
  readonly isPending: boolean;

  // while nothing may close its dialog; one that waits for another press of yours can still be left
  readonly isBusy: boolean;

  // null while nothing failed
  readonly error: unknown;
}

// One change of a moment from its page. The page reads the moment again before onSaved runs, so a form
// that closes then shows what nixie holds.
export function useMomentChange<Name extends ChangeName>(
  name: Name,

  // the moment as the page shows it
  shown: unknown,
  onSaved: () => void = () => {},
): MomentChange<Name> {
  const press = usePress(name, shown);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('moments.read');

  const change = useMutation({
    mutationFn: (input: InputOf<Name>) => runOperation(press, input),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('moments.read') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('moments.find') }),
      ]),
  });

  return {
    send: (input) => {
      change.mutate(input, { onSuccess: onSaved });
    },
    press,
    isOff: change.isPending || isCatchingUp,
    isPending: change.isPending,
    isBusy: change.isPending && press.openSheet === null,
    error: change.error,
  };
}
