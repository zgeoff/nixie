import { buildSecretUse } from './build-secret-use.ts';
import { createSecrets } from './create-secrets.ts';

// create turns the service on in the distribution, and use gives a feature its secrets of one type.
export const secrets = { create: createSecrets, use: buildSecretUse };
