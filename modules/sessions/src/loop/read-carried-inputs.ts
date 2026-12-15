import type { RecordInput } from '@heynixie/log/records';
import { readRecordAttachments } from '@heynixie/log/records';
import { modelInputAddedCodec } from '@heynixie/models';
import invariant from 'tiny-invariant';
import { pickCarriedInputs } from './pick-carried-inputs';
import { StepCutError } from './step-cut-error';
import type { LoopStep } from './types';

export interface CarriedInputs {
  // the inputs to write again after the opening, with their images
  readonly inputs: readonly RecordInput[];

  // the first inbox record that those inputs name, or null when there are none
  readonly firstRead: number | null;
}

// Reads the inbox inputs that a rebuild inside the turn carries onto the new transcript, before the
// rebuild removes the keys of the transcript they sit on.
export async function readCarriedInputs(loop: LoopStep): Promise<CarriedInputs> {
  const run = loop.step.run;

  const carried = pickCarriedInputs(
    loop.records,
    loop.step.input.inbox.map((record) => record.sequence),
  );

  const attachments = await readRecordAttachments(
    run.context.log,
    carried.map((record) => record.sequence),
  );

  const inputs = carried.map((record): RecordInput => {
    const found = attachments.get(record.sequence);

    if (found?.status === 'shredded') {
      throw new StepCutError();
    }

    invariant(
      record.erasable.status === 'readable' &&
        (found?.status === 'readable' || found?.status === 'none'),
      `the input ${record.sequence} that the rebuild carries is not readable`,
    );

    return {
      kind: modelInputAddedCodec.kind,
      definitions: run.context.definitions(),
      payload: record.payload,
      erasable: record.erasable.fields,
      attachments: found.status === 'readable' ? found.attachments : [],
    };
  });

  const reads = carried.flatMap((record) => modelInputAddedCodec.decode(record.payload).read ?? []);

  return { inputs, firstRead: reads.length === 0 ? null : Math.min(...reads) };
}
