import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { toReachedAddress } from '../addresses/to-reached-address.ts';

export type GuestInput =
  | { readonly kind: 'guests'; readonly guests: readonly string[] }
  | InvalidInput;

// The guests that an input names, each once in the one form of an address. The account itself is no
// guest of its own event.
export function parseGuestInput(
  field: string,
  texts: readonly string[] | undefined,
  ownAddress: string,
): GuestInput {
  const addresses = (texts ?? []).map((text) => toReachedAddress(text));
  const wrongAt = addresses.indexOf(null);

  return wrongAt === -1
    ? {
        kind: 'guests',
        guests: [...new Set(addresses.flatMap((address) => address ?? []))].filter(
          (address) => address !== ownAddress,
        ),
      }
    : invalid(
        [field, wrongAt],
        'give one address and nothing else, such as sam@example.org, with plain letters before the @',
      );
}
