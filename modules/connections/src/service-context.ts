import type { Clock } from '@heynixie/clock';
import type { CredentialStore } from '@heynixie/credentials';
import type { ErasureHandle } from '@heynixie/log/erasure';
import type { Definitions, Log } from '@heynixie/log/records';
import type { DatabaseHeldBackend } from './backend/create-database-held-backend';
import type { Connector, OAuthSpec } from './connector/types';
import type { ConnectionErasureRequest } from './erasure/start-connection-erasure';
import type { SerialLock } from './make-serial-lock';
import type { ProviderEndpoints } from './provider/provider-endpoints';

// What the client, consent and connection operations share.
export interface ServiceContext {
  readonly log: Log;
  readonly definitions: () => Definitions;
  readonly store: CredentialStore;
  readonly backend: DatabaseHeldBackend;
  readonly connector: Connector;
  readonly spec: OAuthSpec;
  readonly endpoints: ProviderEndpoints;
  readonly forget: ErasureHandle<ConnectionErasureRequest>;
  readonly now: () => number;
  readonly clock: Clock;
  readonly lock: SerialLock;
  readonly consentLifetimeMs: number;

  // how long a consent waits for the Forget of its account
  readonly forgetWaitMs: number;
}
