import type { SealedSecret } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { Card, EntrySecrets } from '../types.ts';

// Each handle opens as its own part of the card.
export interface SealedCard {
  readonly number: SealedSecret;
  readonly expiry: SealedSecret;
  readonly expiryMonth: SealedSecret;
  readonly expiryYear: SealedSecret;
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
    expiryMonth: secrets.seal(ref, 'expiry', 'month'),
    expiryYear: secrets.seal(ref, 'expiry', 'year'),
    code: secrets.seal(ref, 'code'),
  };
}
