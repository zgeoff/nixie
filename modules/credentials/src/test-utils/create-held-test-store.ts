import type { Clock } from '@heynixie/clock';
import type { AddressCheck } from '@heynixie/egress/address';
import type { Log } from '@heynixie/log/records';
import { createCredentialStore } from '../create-credential-store';
import type { CredentialStore } from '../create-credential-store';
import { deriveFingerprintKey } from '../fingerprint/derive-fingerprint-key';
import { createOwnValueSet } from '../own-values/create-own-value-set';
import type { OwnValueSet } from '../own-values/create-own-value-set';
import { createCredentialRecorder } from '../record/create-credential-recorder';
import { createInMemoryHeldBackend } from './create-in-memory-held-backend';
import type { InMemoryHeldBackend } from './create-in-memory-held-backend';

export interface HeldTestStoreOptions {
  readonly log: Log;
  readonly ca: string;
  readonly clock: Clock;

  // a JSON file that keeps the backend's data across processes
  readonly backendFile?: string;

  // the lookup of a host name; every name goes to the loopback address by default
  readonly resolveHost?: (host: string) => Promise<readonly string[]>;
  readonly tokenRequestTimeoutMs?: number;

  // which resolved addresses count as public; only the loopback address does by default
  readonly checkAddress?: AddressCheck;

  // runs after a token saves and before its record is written
  readonly afterTokenSaved?: () => Promise<void>;

  // runs after a removal counter is read and before the read returns
  readonly afterCounterRead?: (credentialID: string) => Promise<void>;

  // runs before a key is made
  readonly beforeKeyCreated?: () => Promise<void>;
}

export interface HeldTestStore {
  readonly store: CredentialStore;
  readonly backend: InMemoryHeldBackend;
  readonly ownValues: OwnValueSet;
}

// A store with the in-memory held backend and a recorder over a real log. Every request goes over
// the pinned connection to a loopback HTTPS site that signs with `ca`.
export async function createHeldTestStore(options: HeldTestStoreOptions): Promise<HeldTestStore> {
  const recorder = createCredentialRecorder({
    log: options.log,
    definitions: () => ({ snapshotHash: 'test-snapshot' }),
  });

  const backend = createInMemoryHeldBackend({
    recorder,
    ...(options.backendFile === undefined ? {} : { file: options.backendFile }),
    ...(options.afterTokenSaved === undefined ? {} : { afterTokenSaved: options.afterTokenSaved }),
    ...(options.afterCounterRead === undefined
      ? {}
      : { afterCounterRead: options.afterCounterRead }),
    ...(options.beforeKeyCreated === undefined
      ? {}
      : { beforeKeyCreated: options.beforeKeyCreated }),
  });

  const ownValues = createOwnValueSet();

  const store = createCredentialStore({
    secrets: {
      readFileValue: () => '',
      fingerprintKey: await deriveFingerprintKey(Buffer.alloc(32, 7)),
      ownValues,
    },
    resolveHost: options.resolveHost ?? (() => Promise.resolve(['127.0.0.1'])),
    denied: [],
    held: () => ({ backend, recorder }),
    clock: options.clock,
    ...(options.tokenRequestTimeoutMs === undefined
      ? {}
      : { tokenRequestTimeoutMs: options.tokenRequestTimeoutMs }),
    test: {
      checkAddress: options.checkAddress ?? ((address) => address === '127.0.0.1'),
      ca: options.ca,
    },
  });

  return { store, backend, ownValues };
}
