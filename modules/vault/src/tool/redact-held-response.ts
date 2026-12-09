import type { ProviderResponse } from '@heynixie/connectors/connector';
import type { GuardedValue } from '@heynixie/egress/credential';
import { scrubStringsInObject } from '../guard/scrub-strings-in-object';
import type { VaultGuard } from '../types';

// Cuts each value that a fill typed out of what the model and the action's record read
export async function redactHeldResponse(
  guard: Pick<VaultGuard, 'readScrubber'>,
  response: ProviderResponse,
  held: readonly GuardedValue[],
): Promise<ProviderResponse> {
  const scrub = await guard.readScrubber(held);

  return response.kind === 'success'
    ? { ...response, result: scrubStringsInObject(response.result, scrub) }
    : { ...response, reason: scrub(response.reason) };
}
