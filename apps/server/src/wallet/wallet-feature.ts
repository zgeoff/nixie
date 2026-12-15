import {
  buildWalletFeatureProcedures,
  readWalletBodyFields,
  walletPurchasesProjection,
  walletRecordTopics,
  walletToolNames,
} from '@heynixie/wallet';
import { buildFeature } from '../feature/build-feature';
import { startWalletPart } from './start-wallet-part';

export const walletFeature = buildFeature(
  {
    id: 'wallet',
    isEnabled: (config) => config.wallet !== undefined,
    history: { projections: [walletPurchasesProjection], afterVault: true },
    topics: walletRecordTopics,
    early: {
      bodyFieldReader: readWalletBodyFields,
      toolGroup: {
        id: 'wallet',
        names: ['wallet.'],
        buildText: () => 'your payment cards in the vault, to see their budgets and purchases.',
      },
    },
    start: startWalletPart,
    contribute: (wallet) => ({
      buildTools: () => ({ group: 'computer', availableToTasks: wallet.tools }),
      ...(wallet.connector === null
        ? {}
        : { connectors: new Map([[walletToolNames.pay, wallet.connector]]) }),
      procedures: buildWalletFeatureProcedures(wallet.procedures),
    }),
  },
  {
    requires: ['vault', 'computer'],
    needs: ['inputs', 'context', 'vault', 'computer'],
    buildDependencies: (get) => {
      const options = get('inputs').options;

      return [
        {
          vault: get('vault').service,
          computer: get('computer'),
          cleanup: options.cleanup,
          conversionMargin: options.config.wallet?.conversion_margin ?? 0,
          ratesURL: options.config.display?.rates_url ?? null,
        },
        get('context').apiContext,
      ];
    },
  },
);
