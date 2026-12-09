import type { GuardedValue } from '@heynixie/egress/credential';
import type { JSONObject } from '@heynixie/log/records';
import { scrubJSONObject } from '@heynixie/tools/definition';
import type { VaultGuard } from '../types';

// Cuts every vault secret, and each value a fill typed, out of a result. The recorder scrubs what
// the vault holds when the result settles, and the vault can change while the browser works: a
// rotate's refused password is in no entry.
export async function redactHeldResult<Result extends { readonly result: JSONObject }>(
  guard: Pick<VaultGuard, 'readScrubber'>,
  result: Result,
  held: readonly GuardedValue[],
): Promise<Result> {
  const scrub = await guard.readScrubber(held);

  return { ...result, result: scrubJSONObject(result.result, scrub) };
}
