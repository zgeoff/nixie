import { importKept } from '../import/import-kept.ts';
import { buildSecretUse } from './build-secret-use.ts';
import { buildSignInUse } from './build-sign-in-use.ts';
import { createSecrets } from './create-secrets.ts';

// create turns the service on in the distribution, use gives a feature its secrets of one type, and
// signIns.use gives it those that you sign in to in your browser. importKept brings in what an earlier
// nixie kept.
export const secrets = {
  create: createSecrets,
  use: buildSecretUse,
  signIns: { use: buildSignInUse },
  importKept,
};
