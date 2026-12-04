import type { DirectResult } from '@heynixie/tools/definition';
import { redactSecretsInObject } from '../guard/redact-secrets-in-object';

// Dots out each password a fill held out of its result. The vault guard redacts only what the vault
// holds when the result leaves, and the vault can change while the browser works.
export function redactHeldSecrets(result: DirectResult, secrets: readonly string[]): DirectResult {
  return { ...result, result: redactSecretsInObject(result.result, secrets) };
}
