import type { RecordInput } from '@heynixie/log/records';
import { modelReplyCodec } from '@heynixie/models';
import { buildStepRunID } from '@heynixie/tasks/runner';
import { collectNamedInbox } from './build-loop-result';
import type { MessageAnswer } from './build-message-record';
import { collectTurnRecords } from './collect-turn-records';
import type { StepWriter } from './types';

export function buildKeptReply(loop: StepWriter, answer: MessageAnswer, text: string): RecordInput {
  const run = loop.step.run;

  // Keep progress text visible. After a cleanup the step still has to settle its tool calls.
  const hasCalls = answer.frame.message.content.some((block) => block.type === 'call');
  const readSequences = hasCalls ? [] : [...collectNamedInbox(collectTurnRecords(loop.records))];

  const payload = modelReplyCodec.parse({
    ...(readSequences.length === 0 ? {} : { readSequences }),
    ...run.model,
    messageID: `loop-request-${answer.request}`,
    runID: buildStepRunID(loop.step.input),
  });

  return {
    kind: modelReplyCodec.kind,
    definitions: run.context.definitions(),
    payload: modelReplyCodec.encode(payload),
    erasable: { text },
  };
}
