import type { GuardedValue } from '@heynixie/egress/credential';
import type { CardSecret } from '../card/card-secret-schema';
import { buildVaultMarker } from './build-vault-marker';

// The number and the code that a fill typed for a card entry
export function buildCardHeldValues(account: string, card: CardSecret): readonly GuardedValue[] {
  return [
    { value: card.number, kind: 'card_number', marker: buildVaultMarker('card number', account) },
    { value: card.code, kind: 'card_code', marker: buildVaultMarker('card code', account) },
  ];
}
