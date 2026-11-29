import type { ContractClient } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { match } from 'ts-pattern';
import { useNixieClient } from '../utils/use-nixie-client';
import { describePlaceError } from './describe-place-error';
import { writeAfterPasskey } from './write-after-passkey';

type Trust = 'blocked' | 'known' | 'read' | 'act';

export type PlaceRequest =
  | {
      readonly action: 'add';
      readonly place: string;
      readonly trust: Trust;
      readonly name: string | undefined;
    }
  | {
      readonly action: 'change';
      readonly placeID: string;
      readonly trust: Trust | undefined;
      readonly name: string | null | undefined;
    }
  | { readonly action: 'remove'; readonly placeID: string };

export interface PlaceWriter {
  readonly write: (request: PlaceRequest, onDone?: () => void) => void;
  readonly isPending: boolean;
  readonly message: string | null;
}

// Changes the directory, and asks the passkey only for a change that takes it.
export function usePlaceWrites(): PlaceWriter {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (request: PlaceRequest) => sendRequest(nixie.client, request),
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.places.key() }),
  });

  return {
    write: (request, onDone) => {
      mutation.mutate(request, {
        onSuccess: () => {
          onDone?.();
        },
      });
    },
    isPending: mutation.isPending,
    message: mutation.isError ? describePlaceError(mutation.error) : null,
  };
}

function sendRequest(client: ContractClient, request: PlaceRequest): Promise<unknown> {
  const clientActionID = crypto.randomUUID();

  return match(request)
    .with({ action: 'add' }, (add) =>
      writeAfterPasskey(
        client,
        { kind: 'place', action: 'add', target: add.place, trust: add.trust },
        (passkey) =>
          client.places.add({
            clientActionID,
            place: add.place,
            trust: add.trust,
            ...(add.name === undefined ? {} : { name: add.name }),
            ...(passkey === undefined ? {} : { passkey }),
          }),
      ),
    )
    .with({ action: 'change' }, (change) =>
      writeAfterPasskey(
        client,
        {
          kind: 'place',
          action: 'change',
          target: change.placeID,
          ...(change.trust === undefined ? {} : { trust: change.trust }),
        },
        (passkey) =>
          client.places.change({
            clientActionID,
            placeID: change.placeID,
            ...(change.trust === undefined ? {} : { trust: change.trust }),
            ...(change.name === undefined ? {} : { name: change.name }),
            ...(passkey === undefined ? {} : { passkey }),
          }),
      ),
    )
    .with({ action: 'remove' }, (remove) =>
      writeAfterPasskey(
        client,
        { kind: 'place', action: 'remove', target: remove.placeID },
        (passkey) =>
          client.places.remove({
            clientActionID,
            placeID: remove.placeID,
            ...(passkey === undefined ? {} : { passkey }),
          }),
      ),
    )
    .exhaustive();
}
