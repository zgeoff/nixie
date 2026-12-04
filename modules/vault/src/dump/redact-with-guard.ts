import type { JSONObject } from '@heynixie/log/records';
import { redactSecretsInObject } from '../guard/redact-secrets-in-object';
import type { DumpSecrets } from './types';

// Dots out every vault secret and every extra secret from the strings of an object, in each form a
// page can carry them
export async function redactWithGuard(
  secrets: DumpSecrets,
  value: JSONObject,
): Promise<JSONObject> {
  const guarded = await secrets.guard.redactResult(value);

  return redactSecretsInObject(guarded, secrets.extra);
}
