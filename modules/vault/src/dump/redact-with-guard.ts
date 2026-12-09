import type { JSONObject } from '@heynixie/log/records';
import { scrubStringsInObject } from '../guard/scrub-strings-in-object';
import type { DumpSecrets } from './types';

// Cuts every vault secret and every extra secret out of the strings of an object, in each form a
// page can carry them
export async function redactWithGuard(
  secrets: DumpSecrets,
  value: JSONObject,
): Promise<JSONObject> {
  const scrub = await secrets.guard.readScrubber(secrets.extra);

  return scrubStringsInObject(value, scrub);
}
