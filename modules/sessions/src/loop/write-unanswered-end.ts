import type { RecordInput } from '@heynixie/log/records';
import type { ModelCallUsage } from '@heynixie/wire/loop';
import { match } from 'ts-pattern';
import type { RequestEnd } from './run-loop-request';
import type { SentRequest } from './run-model-request';
import type { LoopStep } from './types';
import { writeRequestEnd } from './write-request-end';

export type UnansweredEnd = Exclude<RequestEnd, { readonly kind: 'answer' }>;

// Stores the end of a request that no message answered, with the usage the guest reported, or none
// when it reported none. The records of `beside` go in the same transaction.
export async function writeUnansweredEnd(
  loop: LoopStep,
  sent: SentRequest,
  end: UnansweredEnd,
  beside: readonly RecordInput[] = [],
): Promise<void> {
  const fields = match(end)
    .with({ kind: 'aborted' }, (aborted) => ({
      outcome: 'aborted' as const,
      ...toUsageField(aborted.usage ?? undefined),
    }))
    .with({ kind: 'guest_failed' }, (failed) => ({
      outcome: 'failed' as const,
      error: 'guest',
      ...toUsageField(failed.usage ?? undefined),
      detail: failed.detail,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      outcome: 'failed' as const,
      error: failed.frame.error,
      ...toUsageField(failed.frame.usage),
      detail: failed.frame.detail,
    }))
    .exhaustive();

  await writeRequestEnd(loop, sent.request, fields, beside);
}

function toUsageField(usage: ModelCallUsage | undefined): { readonly usage?: ModelCallUsage } {
  return usage === undefined ? {} : { usage };
}
