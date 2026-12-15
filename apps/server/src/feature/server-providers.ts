import { callToolGroup } from '@heynixie/calls';
import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { toolGroup } from '../conversation/tool-group';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { buildMailContributions } from '../mail/build-mail-contributions';
import { phoneFeature } from '../phone/phone-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { vaultFeature } from '../vault/vault-feature';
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
    provide: () => [
      bodyFieldReader.provide((_log, request) => Promise.resolve(buildCodeRunBodyFields(request))),
    ],
  },
  [phoneFeature.part.name]: phoneFeature,
  [vaultFeature.part.name]: vaultFeature,
  [walletFeature.part.name]: walletFeature,
  mail: { provide: buildMailContributions },
} satisfies ServerProviders;
