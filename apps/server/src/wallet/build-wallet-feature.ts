import {
  readWalletBodyFields,
  walletPurchasesProjection,
  walletToolGroup,
  walletToolNames,
} from '@heynixie/wallet';
import type { PaymentCards } from '@heynixie/wallet';
import { toolActions } from '../action/tool-actions';
import { toolGroup } from '../conversation/tool-group';
import { defineFeature } from '../feature/define-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { entryChangeReader } from '../server/entry-change-reader';
import type { WalletPart } from './start-wallet-part';
import { startWalletPart } from './start-wallet-part';

export function buildWalletFeature(cards: Pick<PaymentCards, 'readSummary' | 'probeEntryChanged'>) {
  return defineFeature({
    id: 'wallet',
    history: { projections: [walletPurchasesProjection] },
    provide: () => [
      toolGroup.provide(walletToolGroup),
      bodyFieldReader.provide((log, request) =>
        readWalletBodyFields(log, request, cards.readSummary),
      ),
      entryChangeReader.provide((db, request) =>
        request.tool === walletToolNames.pay
          ? cards.probeEntryChanged(db, request)
          : Promise.resolve(false),
      ),
    ],
    needs: ['inputs', 'context', 'payment_cards', 'computer'],
    start: (parts) => {
      const options = parts.get('inputs').options;

      return startWalletPart(
        {
          cards: parts.get('payment_cards'),
          computer: parts.get('computer'),
          cleanup: options.cleanup,
          conversionMargin: options.config.wallet?.conversion_margin ?? 0,
          ratesURL: options.config.display?.rates_url ?? null,
        },
        parts.get('context').apiContext,
      );
    },
    publish: [
      toolActions.computer.fromRuntime<WalletPart>((wallet) => ({
        tools: wallet.tools,
        connectors:
          wallet.connector === null
            ? new Map<string, never>()
            : new Map([[walletToolNames.pay, wallet.connector]]),
      })),
    ],
  });
}
