import type { ProviderResponse } from '@heynixie/connectors/connector';
import type { DirectResult } from '@heynixie/tools/definition';
import { z } from 'zod';

const refusalSchema = z.object({
  code: z.string(),
  message: z.string(),
  report: z.unknown().optional(),
});

// The response an action keeps for a refusal: the code, the sentence and, when the guest sent one,
// the fill report, which names each field and why it was or was not filled and never holds a
// value. A busy computer asks the queue to retry.
export function toProviderRefusal(result: DirectResult): ProviderResponse {
  const refused = refusalSchema.parse(result.result['refused']);
  const head = `${refused.code}: ${refused.message}`;

  const reason =
    refused.report === undefined || refused.report === null
      ? head
      : `${head}. Report: ${JSON.stringify(refused.report)}`;

  const isRetryable = refused.code === 'BUSY' || refused.code === 'COMPUTER_MOVING';

  return isRetryable ? { kind: 'refused_retryable', reason } : { kind: 'refused', reason };
}
