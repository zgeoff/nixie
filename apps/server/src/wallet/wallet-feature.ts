import {
  readWalletBodyFields,
  walletPurchasesProjection,
  walletToolGroup,
  walletToolNames,
} from '@heynixie/wallet';
import { toolActions } from '../action/tool-actions';
import { desktop } from '../computer/desktop';
import { toolGroup } from '../conversation/tool-group';
import { defineFeature } from '../feature/define-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { paymentCards } from './payment-cards';
import type { WalletPart } from './start-wallet-part';
import { startWalletPart } from './start-wallet-part';

export const walletFeature = defineFeature({
  id: 'wallet',
  history: { projections: [walletPurchasesProjection] },
  provide: () => [toolGroup.provide(walletToolGroup)],
  connect: (read) => [
    bodyFieldReader.provide((log, request) =>
      readWalletBodyFields(log, request, (source, account) =>
        paymentCards.get(read()).readCardSummary(source, account),
      ),
    ),
  ],
  needs: ['inputs', 'context'],
  consumes: [paymentCards, desktop],
  start: (parts, read) => {
    const options = parts.get('inputs').options;

    return startWalletPart(
      {
        cards: paymentCards.get(read()),
        computer: desktop.get(read()),
        cleanup: options.cleanup,
        conversionMargin: options.config.wallet?.conversion_margin ?? 0,
        ratesURL: options.config.display?.rates_url ?? null,
      },
      parts.get('context').apiContext,
    );
  },
  offers: [
    toolActions.computer.from<WalletPart>((wallet) => ({
      tools: wallet.tools,
      connectors:
        wallet.connector === null
          ? new Map<string, never>()
          : new Map([[walletToolNames.pay, wallet.connector]]),
    })),
  ],
});
