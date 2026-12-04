import { createCredentialStore } from '../create-credential-store';
import type { CredentialStore } from '../create-credential-store';
import { createResolver } from '../file/create-resolver';
import { deriveFingerprintKey } from '../fingerprint/derive-fingerprint-key';
import { createOwnValueSet } from '../own-values/create-own-value-set';
import type { OwnValueSet } from '../own-values/create-own-value-set';
import type { FileCredentialRef, ResolveCredential, SecretsFile } from '../types';
import type { VaultBackend } from '../vault/types';
import { createInMemoryHeldBackend } from './create-in-memory-held-backend';

export interface TestCredentials {
  readonly resolveCredential: ResolveCredential;
  readonly store: CredentialStore;
  readonly ownValues: OwnValueSet;
}

export interface TestCredentialGroups {
  readonly model_credentials?: Readonly<Record<string, string>>;
  readonly connector_credentials?: Readonly<Record<string, string>>;
  readonly settings?: Readonly<Record<string, string>>;
}

export type TestCredentialSite =
  | {
      // the certificate authority that a loopback site signs with; every host then resolves to the
      // loopback address, and the store sends there
      readonly ca: string;
    }
  | {
      // where the store sends each request after its checks, such as the global fetch, so a mock
      // network answers it; every host then resolves to a public address
      readonly transport: (url: string, init: RequestInit) => Promise<Response>;
    };

// A real resolver and store over the groups a test names. Without a site, the store's resolver
// finds no host.
export async function createTestCredentials(
  groups: TestCredentialGroups = {},
  site?: TestCredentialSite,
  vault?: () => VaultBackend,
): Promise<TestCredentials> {
  const file: SecretsFile = {
    deployment_key: Buffer.alloc(32, 5).toString('base64'),
    model_credentials: groups.model_credentials ?? {},
    connector_credentials: groups.connector_credentials ?? {},
    settings: groups.settings ?? {},
  };

  const ownValues = createOwnValueSet();
  const addresses = buildSiteAddresses(site);
  const siteTest = site === undefined ? {} : { test: buildSiteTest(site) };

  const recorder = {
    write: () => Promise.resolve(),
    readOpenRefreshes: () => Promise.resolve([]),
  };

  const backend = createInMemoryHeldBackend({ recorder });

  const store = createCredentialStore({
    secrets: {
      readFileValue: (ref: FileCredentialRef) => file[ref.group][ref.name] ?? '',
      fingerprintKey: await deriveFingerprintKey(Buffer.alloc(32, 5)),
      ownValues,
    },
    resolveHost: () => Promise.resolve(addresses),
    denied: [],
    held: () => ({ backend, recorder }),
    ...(vault === undefined ? {} : { vault }),
    ...siteTest,
  });

  return { resolveCredential: createResolver(file), store, ownValues };
}

// The loopback address for a site with its own certificate authority, and a documentation address
// for a site that a transport answers, which no real server holds.
function buildSiteAddresses(site: TestCredentialSite | undefined): string[] {
  if (site === undefined) {
    return [];
  }

  return 'transport' in site ? ['203.0.113.7'] : ['127.0.0.1'];
}

function buildSiteTest(site: TestCredentialSite) {
  return 'transport' in site
    ? { checkAddress: () => true, transport: site.transport }
    : { checkAddress: () => true, ca: site.ca };
}
