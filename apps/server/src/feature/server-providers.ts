import { callToolGroup } from '@heynixie/calls';
import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { probeVaultEntryChanged, readCardSummary } from '@heynixie/vault';
import type { PaymentCards } from '@heynixie/wallet';
import { walletToolNames } from '@heynixie/wallet';
import { toolGroup } from '../conversation/tool-group';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { buildMailContributions } from '../mail/build-mail-contributions';
import { phoneFeature } from '../phone/phone-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { entryChangeReader } from '../server/entry-change-reader';
import { vaultFeature } from '../vault/vault-feature';
import { buildWalletFeature } from '../wallet/build-wallet-feature';
import type { ServerProviders } from './types';

export const serverProviders = buildServerProviders({
  readSummary: readCardSummary,
  probeEntryChanged: probeVaultEntryChanged,
});

export function buildServerProviders(
  cards: Pick<PaymentCards, 'readSummary' | 'probeEntryChanged'>,
) {
  return {
    voice: { provide: () => [toolGroup.provide(callToolGroup)] },
    google: {
      provide: () => [
        bodyFieldReader.provide((...args) => readGoogleBodyFields(buildGoogleToolkit(), ...args)),
      ],
    },
    devices: { provide: () => [bodyFieldReader.provide(readPackageBodyFields)] },

    // Stored code.run proposals keep their program even after the code section leaves the config.
    always: {
      provide: () => [
        bodyFieldReader.provide((_log, request) =>
          Promise.resolve(buildCodeRunBodyFields(request)),
        ),
      ],
    },
    [phoneFeature.part.name]: phoneFeature,
    [vaultFeature.part.name]: {
      ...vaultFeature,
      provide: (config) => [
        ...vaultFeature.provide(),
        entryChangeReader.provide((db, request) =>
          config.wallet !== undefined && request.tool === walletToolNames.pay
            ? Promise.resolve(false)
            : probeVaultEntryChanged(db, request),
        ),
      ],
    },
    wallet: buildWalletFeature(cards),
    mail: { provide: buildMailContributions },
  } satisfies ServerProviders;
}
