import { callToolGroup } from '@heynixie/calls';
import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { readVaultBodyFields } from '@heynixie/vault';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { mailProvider } from '../mail/mail-provider';
import { phoneProvider } from '../phone/phone-provider';
import { walletProvider } from '../wallet/wallet-provider';
import type { ServerProviders } from './types';

export const serverProviders: ServerProviders = {
  voice: { toolGroup: callToolGroup },
  google: {
    buildBodyFieldReader:
      () =>
      (...args) =>
        readGoogleBodyFields(buildGoogleToolkit(), ...args),
  },
  devices: { buildBodyFieldReader: () => readPackageBodyFields },

  // Stored code.run proposals keep their program even after the code section leaves the config.
  always: {
    buildBodyFieldReader: () => (_log, request) => Promise.resolve(buildCodeRunBodyFields(request)),
  },
  vault: { buildBodyFieldReader: () => readVaultBodyFields },
  wallet: walletProvider,
  mail: mailProvider,
  phone: phoneProvider,
};
