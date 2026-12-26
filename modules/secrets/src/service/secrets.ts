import { importKept } from '../import/import-kept.ts';
import { buildSealableUse } from './build-sealable-use.ts';
import { buildSecretUse } from './build-secret-use.ts';
import { buildSignInUse } from './build-sign-in-use.ts';
import { createSecrets } from './create-secrets.ts';

// create turns the service on in the distribution. use, signIns.use and sealable.use give a feature
// its secrets of one type: plain ones, those you sign in to in your browser, and those it may seal
// under keys of its own. importKept brings in what an earlier nixie kept.
export const secrets = {
  create: createSecrets,
  use: buildSecretUse,
  signIns: { use: buildSignInUse },
  sealable: { use: buildSealableUse },
  importKept,
};
