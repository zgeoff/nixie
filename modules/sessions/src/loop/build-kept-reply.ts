import type { RecordInput } from '@heynixie/log/records';
import { modelReplyCodec } from '@heynixie/models';
import { buildStepRunID } from '@heynixie/tasks/runner';
import type { StepWriter } from './types';

export function buildKeptReply(loop: StepWriter, request: number, text: string): RecordInput {
  const run = loop.step.run;

  const payload = modelReplyCodec.parse({
    ...run.model,
    messageID: `loop-request-${request}`,
    runID: buildStepRunID(loop.step.input),
    isKept: true,
  });

  return {
    kind: modelReplyCodec.kind,
    definitions: run.context.definitions(),
    payload: modelReplyCodec.encode(payload),
    erasable: { text },
  };
}
