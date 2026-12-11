import type { RecordInput } from '@heynixie/log/records';
import { messageFieldsSchema, modelMessageCodec } from '@heynixie/models';
import { toStoredUsage } from './to-stored-usage';
import type { AnswerFrame, LoopStep } from './types';

export function buildMessageRecord(
  loop: LoopStep,
  request: number,
  frame: AnswerFrame,
): RecordInput {
  const run = loop.step.run;
  const calls = frame.message.content.filter((block) => block.type === 'call').length;

  const payload = modelMessageCodec.parse({
    ...run.model,
    request,
    stop: frame.stop,
    calls,
    usage: toStoredUsage(frame.usage),
  });

  return {
    kind: modelMessageCodec.kind,
    definitions: run.context.definitions(),
    payload: modelMessageCodec.encode(payload),
    erasable: messageFieldsSchema.parse({ message: frame.message }),
  };
}
