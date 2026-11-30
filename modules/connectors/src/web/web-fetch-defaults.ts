import { imageLimits } from '@heynixie/contract';
import type { SecretsEntryName } from '@heynixie/credentials';
import type { SandboxLimits } from '@heynixie/sandbox';
import { sandboxSizes } from '@heynixie/sandbox';
import type { FetchLimits } from '@heynixie/wire/fetch';
import { defaultFetchTextBytes } from '@heynixie/wire/fetch';

export interface WebFetchConfig {
  readonly limits: FetchLimits;
  readonly sandboxLimits: SandboxLimits;
  readonly linkPathChars: number;
  readonly pageStoreBytes: number;
  readonly imageLongEdge: number;

  // how long a stored page answers a url or link call; 0 turns the cache off
  readonly cacheMs: number;
  readonly backoff: {
    readonly backoffMs: number;
    readonly backoffCapMs: number;
    readonly backoffWaitMs: number;
  };

  // whether a typed URL's exemption from the secret scan covers its redirects too
  readonly secretTypedURLCovers: 'named_url' | 'redirects';

  // the address of the npm registry that device pages' packages come from, with no trailing slash
  readonly packageRegistry: string;

  // the entries of the secrets file whose values the scan matches exactly
  readonly secretOwnValues: readonly SecretsEntryName[];
  readonly secretOwnValueMinChars: number;
}

export const webFetchDefaults: WebFetchConfig = {
  limits: {
    bodyBytes: 2_097_152,
    timeoutMs: 15_000,
    redirects: 5,
    textBytes: defaultFetchTextBytes,
    imageBytes: imageLimits.bytes,
  },
  sandboxLimits: sandboxSizes.fetch,
  linkPathChars: 24,
  pageStoreBytes: 20_971_520,
  imageLongEdge: imageLimits.longEdge,
  cacheMs: 300_000,
  backoff: { backoffMs: 30_000, backoffCapMs: 300_000, backoffWaitMs: 5000 },
  secretTypedURLCovers: 'redirects',
  packageRegistry: 'https://registry.npmjs.org',
  secretOwnValues: [
    'deployment_key',
    'impd_token',
    'definitions_export_token',
    'definitions_export_app_key',
    'atc_token',
    'model_credentials',
    'connector_credentials',
  ],
  secretOwnValueMinChars: 8,
};
