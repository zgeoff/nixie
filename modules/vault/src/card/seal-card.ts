import type { SealedSecret } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { Card, EntrySecrets } from '../types.ts';

// The three secrets of a card, still closed.
export interface SealedCard {
  readonly number: SealedSecret;
  readonly expiry: SealedSecret;
  readonly code: SealedSecret;
}

export function sealCard(
  secrets: Pick<EntrySecrets, 'seal'>,
  card: Pick<Card, 'refs'>,
): SealedCard {
  const [number, expiry, code] = card.refs;

  invariant(
    number !== undefined && expiry !== undefined && code !== undefined,
    'a card keeps its number, its expiry and its code',
  );

  return {
    number: secrets.seal(number),
    expiry: secrets.seal(expiry),
    code: secrets.seal(code),
  };
}
