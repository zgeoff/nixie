import type { SecretGuard } from '@heynixie/connectors/computer';

// What a dump is written under: the file's name without its extension, and the secrets to dot out
export interface DumpRequest {
  readonly name: string;
  readonly secrets: DumpSecrets;
}

export interface DumpSecrets {
  // the vault's guard, which dots out each secret that an entry holds
  readonly guard: SecretGuard;

  // secrets that no entry holds, such as a password that a rotate made and the site refused
  readonly extra: readonly string[];
}
