import type { PolicyInput, WiredRead, WiredReadPort } from '@heynixie/kernel';
import type { CardOffer } from './types.ts';

// What else the card can do about the action, or nothing when that can't be read, because the
// question itself still has to reach you.
export async function readCardOffers(
  readOffers: WiredReadPort<[asked: PolicyInput], readonly CardOffer[]> | undefined,
  wired: WiredRead,
  asked: PolicyInput,
): Promise<readonly CardOffer[]> {
  try {
    const offers = await readOffers?.(wired, asked);

    return offers ?? [];
  } catch {
    return [];
  }
}
