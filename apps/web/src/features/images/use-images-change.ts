import type { InputOf } from '@heynixie/contract';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { SETTINGS_CHANGE_KEY } from './constants.ts';

// One button of the settings, which then reads them again. shown is what the page shows of the
// setting, as images.read-settings answered it.
export function useImagesChange(shown: unknown) {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'images.read-settings', {}));
  const press = usePress('images.change-settings', shown);
  const queryClient = useQueryClient();

  // One change at a time, because a saved profile sends every profile as the page last read it.
  const changing = useIsMutating({ mutationKey: SETTINGS_CHANGE_KEY });

  const change = useMutation({
    mutationKey: SETTINGS_CHANGE_KEY,
    mutationFn: (input: InputOf<'images.change-settings'>) => runOperation(press, input),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('images.read-settings') }),
  });

  return {
    press,
    read,
    run: change.mutate,

    // Until a read that is under way, tries again or waits has worked, the page can show an old
    // setting, and a save would bring it back.
    isPending: changing > 0 || read.isError || read.fetchStatus !== 'idle',

    // whether nixie or the passkey sheet has the press, so nothing may close its dialog
    isBusy: change.isPending && press.openSheet === null,
    error: change.isError ? change.error : null,
  };
}
