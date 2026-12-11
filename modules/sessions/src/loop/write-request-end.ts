import { modelRequestEndedCodec } from '@heynixie/models';
import type { ModelCallUsage } from '@heynixie/wire/loop';
import { toStoredUsage } from './to-stored-usage';
import type { LoopStep } from './types';
import { writeStepRecords } from './write-step-records';

export interface RequestEndFields {
  readonly outcome: 'interrupted' | 'failed' | 'aborted';
  readonly error?: string;
  readonly usage: ModelCallUsage;
  readonly isEstimated?: true;
  readonly detail?: string;
}

// Stores a request's end once, while no message and no end names the request, and counts its
// usage toward the run's budget.
export async function writeRequestEnd(
  loop: LoopStep,
  request: number,
  fields: RequestEndFields,
): Promise<void> {
  const run = loop.step.run;

  const payload = modelRequestEndedCodec.parse({
    ...run.model,
    request,
    outcome: fields.outcome,
    ...(fields.error === undefined ? {} : { error: fields.error }),
    usage: toStoredUsage(fields.usage),
    ...(fields.isEstimated === undefined ? {} : { isEstimated: true }),
  });

  const record = {
    kind: modelRequestEndedCodec.kind,
    definitions: run.context.definitions(),
    payload: modelRequestEndedCodec.encode(payload),
    ...(fields.detail === undefined ? {} : { erasable: { detail: fields.detail } }),
  };

  const written = await writeStepRecords(loop, [record], { openRequest: request });

  if (written !== null) {
    await run.onModelCall?.(fields.usage);
  }
}
