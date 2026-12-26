import type { SealedSecret } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { Card, EntrySecrets } from '../types.ts';

// One secret, closed three times: each handle opens as its own part of the card and no other.
export interface SealedCard {
  readonly number: SealedSecret;
  readonly expiry: SealedSecret;
  readonly code: SealedSecret;
}

export function sealCard(
  secrets: Pick<EntrySecrets, 'seal'>,
  card: Pick<Card, 'refs'>,
): SealedCard {
  const [ref] = card.refs;

  invariant(ref !== undefined, 'a card keeps one secret');

  return {
    number: secrets.seal(ref, 'number'),
    expiry: secrets.seal(ref, 'expiry'),
    code: secrets.seal(ref, 'code'),
  };
}
