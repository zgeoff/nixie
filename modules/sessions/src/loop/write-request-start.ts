import { modelRequestStartedCodec } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { StepWriter } from './types';
import { writeStepRecords } from './write-step-records';

export interface RequestStart {
  readonly purpose: 'turn' | 'compaction';
  readonly inputHash: string;
  readonly inputBytes: number;
}

// Gives the sequence of the request's model.request_started.
export async function writeRequestStart(loop: StepWriter, start: RequestStart): Promise<number> {
  const run = loop.step.run;

  const payload = modelRequestStartedCodec.parse({
    ...run.model,
    ...start,
    stepKey: loop.step.input.stepKey,
  });

  const written = await writeStepRecords(loop, [
    {
      kind: modelRequestStartedCodec.kind,
      definitions: run.context.definitions(),
      payload: modelRequestStartedCodec.encode(payload),
    },
  ]);

  const [started] = written ?? [];

  invariant(started !== undefined, 'the request record was not written');

  return started.sequence;
}
