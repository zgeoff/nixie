import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import type { Press } from '../../system/act/types.ts';
import { usePress } from '../../system/act/use-press.ts';
import type { OperationName } from '../../system/types.ts';
import type { ListedPlace } from './types.ts';

export type PlaceChange =
  | { readonly kind: 'block'; readonly place: string }
  | { readonly kind: 'remove'; readonly placeID: string }
  | { readonly kind: 'lift'; readonly placeID: string; readonly becomes: 'known' | 'removed' }
  | { readonly kind: 'rename'; readonly placeID: string; readonly name: string | null };

export interface PlaceChanging {
  readonly change: UseMutationResult<unknown, Error, PlaceChange>;

  // each button's own press, for the page to say what it waits for
  readonly presses: readonly Pick<Press<OperationName>, 'name' | 'state' | 'openSheet'>[];
}

// Changes one entry of the list, then reads the list again, whatever nixie answered.
export function usePlaceChange(place: ListedPlace): PlaceChanging {
  const queryClient = useQueryClient();
  const block = usePress('places.block', place);
  const remove = usePress('places.remove', place);
  const lift = usePress('places.lift-block', place);
  const rename = usePress('places.rename', place);

  const change = useMutation({
    mutationFn: (asked: PlaceChange): Promise<unknown> =>
      match(asked)
        .with({ kind: 'block' }, (one) => runOperation(block, { place: one.place }))
        .with({ kind: 'remove' }, (one) => runOperation(remove, { placeID: one.placeID }))
        .with({ kind: 'lift' }, (one) =>
          runOperation(lift, { placeID: one.placeID, becomes: one.becomes }),
        )
        .with({ kind: 'rename' }, (one) =>
          runOperation(rename, { placeID: one.placeID, name: one.name }),
        )
        .exhaustive(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('places.list') }),
  });

  return { change, presses: [block, remove, lift, rename] };
}
