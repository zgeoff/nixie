import { match } from 'ts-pattern';
import { collectTranscript } from './collect-transcript';
import { pickRequestEstimate } from './pick-request-estimate';
import type { RequestEnd } from './run-loop-request';
import type { SentRequest } from './run-model-request';
import type { LoopStep } from './types';
import { writeRequestEnd } from './write-request-end';

export type UnansweredEnd = Exclude<RequestEnd, { readonly kind: 'answer' }>;

// Stores the end of a request that no message answered, with the usage the guest reported or an
// estimate when it reported none.
export async function writeUnansweredEnd(
  loop: LoopStep,
  sent: SentRequest,
  end: UnansweredEnd,
): Promise<void> {
  const estimate = pickRequestEstimate(collectTranscript(loop.records), sent.inputBytes);

  const fields = match(end)
    .with({ kind: 'aborted' }, (aborted) => ({
      outcome: 'aborted' as const,
      usage: aborted.usage ?? estimate,
      ...(aborted.usage === null ? { isEstimated: true as const } : {}),
    }))
    .with({ kind: 'guest_failed' }, (failed) => ({
      outcome: 'failed' as const,
      error: 'guest',
      usage: failed.usage ?? estimate,
      ...(failed.usage === null ? { isEstimated: true as const } : {}),
      detail: failed.detail,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      outcome: 'failed' as const,
      error: failed.frame.error,
      usage: failed.frame.usage ?? estimate,
      ...(failed.frame.usage === undefined ? { isEstimated: true as const } : {}),
      detail: failed.frame.detail,
    }))
    .exhaustive();

  await writeRequestEnd(loop, sent.request, fields);
}
