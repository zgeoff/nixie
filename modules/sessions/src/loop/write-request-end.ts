import type { RecordInput } from '@heynixie/log/records';
import { modelRequestEndedCodec } from '@heynixie/models';
import type { ModelCallUsage } from '@heynixie/wire/loop';
import { toStoredUsage } from './to-stored-usage';
import type { LoopStep } from './types';
import { writeStepRecords } from './write-step-records';

export interface RequestEndFields {
  readonly outcome: 'interrupted' | 'failed' | 'aborted';
  readonly error?: string;

  // absent when the guest reported none
  readonly usage?: ModelCallUsage;
  readonly detail?: string;
}

// Stores a request's end once, while no message and no end names the request, and counts the
// usage its guest reported toward the run's budget. An end with no usage counts nothing. The records
// of `beside` go in the same transaction.
export async function writeRequestEnd(
  loop: LoopStep,
  request: number,
  fields: RequestEndFields,
  beside: readonly RecordInput[] = [],
): Promise<void> {
  const run = loop.step.run;
  const usage = fields.usage;

  const payload = modelRequestEndedCodec.parse({
    ...run.model,
    request,
    outcome: fields.outcome,
    ...(fields.error === undefined ? {} : { error: fields.error }),
    ...(usage === undefined ? {} : { usage: toStoredUsage(usage) }),
  });

  const record = {
    kind: modelRequestEndedCodec.kind,
    definitions: run.context.definitions(),
    payload: modelRequestEndedCodec.encode(payload),
    ...(fields.detail === undefined ? {} : { erasable: { detail: fields.detail } }),
  };

  const written = await writeStepRecords(loop, [record, ...beside], { openRequest: request });

  if (written !== null && usage !== undefined) {
    await run.onModelCall?.(usage);
  }
}
