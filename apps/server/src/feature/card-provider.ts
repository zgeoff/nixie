import { buildPaymentCards } from '@heynixie/vault';
import type { ServerPartValues } from '../part/server-part-values';
import type { PartDeclaration } from '../types';

export type CardProvider = PartDeclaration<ServerPartValues, 'payment_cards'>;

export const cardProvider: CardProvider = {
  name: 'payment_cards',
  feature: 'vault',
  needs: ['vault', 'context'],
  start: (parts) =>
    Promise.resolve(
      buildPaymentCards(parts.get('vault').service, parts.get('context').apiContext.log),
    ),
};
