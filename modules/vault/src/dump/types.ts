import type { GuardedValue } from '@heynixie/egress/credential';
import type { VaultGuard } from '../types';

// What a dump is written under: the file's name without its extension, and the secrets to cut out
export interface DumpRequest {
  readonly name: string;
  readonly secrets: DumpSecrets;
}

export interface DumpSecrets {
  // the vault's guard, which cuts out each secret that an entry holds
  readonly guard: Pick<VaultGuard, 'readScrubber'>;

  // secrets that no entry holds, such as a password that a rotate made and the site refused
  readonly extra: readonly GuardedValue[];
}
