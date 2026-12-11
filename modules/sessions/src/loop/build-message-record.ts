import type { RecordInput } from '@heynixie/log/records';
import { messageFieldsSchema, modelMessageCodec } from '@heynixie/models';
import type { ModelCallUsage } from '@heynixie/wire/loop';
import { toStoredUsage } from './to-stored-usage';
import type { AnswerFrame, StepWriter } from './types';

export interface MessageAnswer {
  // the sequence of the request's model.request_started
  readonly request: number;
  readonly frame: AnswerFrame;

  // the usage the message holds when the answer reports none
  readonly estimate: ModelCallUsage;
}

export function buildMessageRecord(loop: StepWriter, answer: MessageAnswer): RecordInput {
  const run = loop.step.run;
  const frame = answer.frame;
  const calls = frame.message.content.filter((block) => block.type === 'call').length;

  const payload = modelMessageCodec.parse({
    ...run.model,
    request: answer.request,
    stop: frame.stop,
    calls,
    usage: toStoredUsage(frame.usage ?? answer.estimate),
    ...(frame.usage === undefined ? { isEstimated: true } : {}),
  });

  return {
    kind: modelMessageCodec.kind,
    definitions: run.context.definitions(),
    payload: modelMessageCodec.encode(payload),
    erasable: messageFieldsSchema.parse({ message: frame.message }),
  };
}
