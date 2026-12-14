import type { RecordInput } from '@heynixie/log/records';
import { modelReplyCodec } from '@heynixie/models';
import { buildStepRunID } from '@heynixie/tasks/runner';
import { collectNamedInbox } from './build-loop-result';
import { collectTurnRecords } from './collect-turn-records';
import type { StepWriter } from './types';

export function buildKeptReply(loop: StepWriter, request: number, text: string): RecordInput {
  const run = loop.step.run;
  const readSequences = [...collectNamedInbox(collectTurnRecords(loop.records))];

  const payload = modelReplyCodec.parse({
    ...(readSequences.length === 0 ? {} : { readSequences }),
    ...run.model,
    messageID: `loop-request-${request}`,
    runID: buildStepRunID(loop.step.input),
  });

  return {
    kind: modelReplyCodec.kind,
    definitions: run.context.definitions(),
    payload: modelReplyCodec.encode(payload),
    erasable: { text },
  };
}
