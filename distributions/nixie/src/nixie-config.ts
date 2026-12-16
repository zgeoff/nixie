import type { Clock, Policy } from '@heynixie/core';
import type { NixieOperations } from './build-nixie-features.ts';

export interface NixieConfig {
  readonly dataPath: string;

  // A file outside the database holding the 32-byte root key.
  readonly rootKeyPath: string;
}

export interface NixieInstallDeps {
  readonly clock?: Clock;
}

export interface NixieDeps extends NixieInstallDeps {
  // Replaces the standard policy, which allows every granted call.
  readonly policy?: Policy<NixieOperations>;
}
