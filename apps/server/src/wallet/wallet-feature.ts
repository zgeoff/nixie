import {
  readWalletBodyFields,
  walletPurchasesProjection,
  walletToolGroup,
  walletToolNames,
} from '@heynixie/wallet';
import { toolActions } from '../action/tool-actions';
import { toolGroup } from '../conversation/tool-group';
import { defineFeature } from '../feature/define-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { vaultFeature } from '../vault/vault-feature';
import { startWalletPart } from './start-wallet-part';

export const walletFeature = defineFeature({
  id: 'wallet',
  history: { projections: [walletPurchasesProjection] },
  provide: () => [
    toolGroup.provide(walletToolGroup),
    bodyFieldReader.provide(readWalletBodyFields),
  ],
  requires: ['computer'],
  needs: ['inputs', 'context', vaultFeature, 'computer'],
  start: (parts) => {
    const options = parts.get('inputs').options;

    return startWalletPart(
      {
        vault: parts.get('vault').service,
        computer: parts.get('computer'),
        cleanup: options.cleanup,
        conversionMargin: options.config.wallet?.conversion_margin ?? 0,
        ratesURL: options.config.display?.rates_url ?? null,
      },
      parts.get('context').apiContext,
    );
  },
  contribute: (wallet) => [
    toolActions.computer.provide({
      tools: wallet.tools,
      connectors:
        wallet.connector === null
          ? new Map<string, never>()
          : new Map([[walletToolNames.pay, wallet.connector]]),
    }),
  ],
});
