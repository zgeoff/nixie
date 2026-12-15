import { callToolGroup } from '@heynixie/calls';
import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { walletToolNames } from '@heynixie/wallet';
import { toolGroup } from '../conversation/tool-group';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { buildMailContributions } from '../mail/build-mail-contributions';
import { phoneFeature } from '../phone/phone-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { entryChangeReader } from '../server/entry-change-reader';
import { vaultFeature } from '../vault/vault-feature';
import { paymentCards } from '../wallet/payment-cards';
import { walletFeature } from '../wallet/wallet-feature';
import type { ServerProviders } from './types';

export const serverProviders = {
  voice: { provide: () => [toolGroup.provide(callToolGroup)] },
  google: {
    provide: () => [
      bodyFieldReader.provide((...args) => readGoogleBodyFields(buildGoogleToolkit(), ...args)),
    ],
  },
  devices: { provide: () => [bodyFieldReader.provide(readPackageBodyFields)] },

  // Stored code.run proposals keep their program even after the code section leaves the config.
  always: {
    connect: (read) => [
      entryChangeReader.provide((db, request) =>
        request.tool === walletToolNames.pay
          ? (paymentCards.collect(read())[0]?.probeCardChanged(db, request) ??
            Promise.resolve(false))
          : Promise.resolve(false),
      ),
    ],
    provide: () => [
      bodyFieldReader.provide((_log, request) => Promise.resolve(buildCodeRunBodyFields(request))),
    ],
  },
  [phoneFeature.part.name]: phoneFeature,
  [vaultFeature.part.name]: vaultFeature,
  [walletFeature.part.name]: walletFeature,
  mail: { provide: buildMailContributions },
} satisfies ServerProviders;
