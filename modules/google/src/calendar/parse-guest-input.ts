import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { toMailAddress } from '@heynixie/mail-text';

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
  const addresses = (texts ?? []).map((text) => toMailAddress(text));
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
        'give one address in plain letters and nothing else, such as sam@example.org',
      );
}
