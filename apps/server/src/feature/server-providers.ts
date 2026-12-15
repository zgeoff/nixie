import { callToolGroup } from '@heynixie/calls';
import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { probeVaultEntryChanged, readVaultBodyFields } from '@heynixie/vault';
import { toolGroup } from '../conversation/tool-group';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { buildMailContributions } from '../mail/build-mail-contributions';
import { buildPhoneContributions } from '../phone/build-phone-contributions';
import { bodyFieldReader } from '../server/body-field-reader';
import { entryChangeReader } from '../server/entry-change-reader';
import { buildWalletContributions } from '../wallet/build-wallet-contributions';
import type { ServerProviders } from './types';

export const serverProviders = {
  voice: () => [toolGroup.provide(callToolGroup)],
  google: () => [
    bodyFieldReader.provide((...args) => readGoogleBodyFields(buildGoogleToolkit(), ...args)),
  ],
  devices: () => [bodyFieldReader.provide(readPackageBodyFields)],

  // Stored code.run proposals keep their program even after the code section leaves the config.
  always: () => [
    bodyFieldReader.provide((_log, request) => Promise.resolve(buildCodeRunBodyFields(request))),
  ],
  vault: () => [
    bodyFieldReader.provide(readVaultBodyFields),
    entryChangeReader.provide(probeVaultEntryChanged),
  ],
  wallet: buildWalletContributions,
  mail: buildMailContributions,
  phone: buildPhoneContributions,
} satisfies ServerProviders;
