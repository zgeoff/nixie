import type { GuardedValue } from '@heynixie/egress/credential';
import type { DirectResult } from '@heynixie/tools/definition';
import { scrubStringsInObject } from '../guard/scrub-strings-in-object';
import type { VaultGuard } from '../types';

// Cuts each value that a fill typed out of its result, with the marker that names it. The recorder
// scrubs what the vault holds when the result settles, and the vault can change while the browser
// works: a rotate's refused password is in no entry.
export async function redactHeldSecrets(
  guard: Pick<VaultGuard, 'readScrubber'>,
  result: DirectResult,
  held: readonly GuardedValue[],
): Promise<DirectResult> {
  const scrub = await guard.readScrubber(held);

  return { ...result, result: scrubStringsInObject(result.result, scrub) };
}
