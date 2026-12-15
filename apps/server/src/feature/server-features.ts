import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { voiceFeature } from '../call/voice-feature';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { buildMailContributions } from '../mail/build-mail-contributions';
import { phoneFeature } from '../phone/phone-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { vaultFeature } from '../vault/vault-feature';
import { walletFeature } from '../wallet/wallet-feature';

export const googleFeature = {
  id: 'google',
  provide: () => [
    bodyFieldReader.provide((...args) => readGoogleBodyFields(buildGoogleToolkit(), ...args)),
  ],
} as const;

export const devicesFeature = {
  id: 'devices',
  provide: () => [bodyFieldReader.provide(readPackageBodyFields)],
} as const;

// Stored code.run proposals keep their program even after the code section leaves the config.
export const storedProposals = {
  id: 'always',
  provide: () => [
    bodyFieldReader.provide((_log, request) => Promise.resolve(buildCodeRunBodyFields(request))),
  ],
} as const;

export const mailFeature = { id: 'mail', provide: buildMailContributions } as const;

export const serverFeatures = [
  voiceFeature,
  googleFeature,
  devicesFeature,
  storedProposals,
  phoneFeature,
  vaultFeature,
  walletFeature,
  mailFeature,
] as const;
