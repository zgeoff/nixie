import type { LogRecord } from '@heynixie/log/records';
import { buildKeptReply } from './build-kept-reply';
import type { MessageAnswer } from './build-message-record';
import { buildMessageRecord } from './build-message-record';
import type { StepWriter } from './types';
import { writeStepRecords } from './write-step-records';

// Stores the answer's message, and its text as a reply kept whatever becomes of the step, in one
// transaction. Gives null when another step ended the request first, and the message first.
export function writeLoopAnswer(
  loop: StepWriter,
  answer: MessageAnswer,
): Promise<readonly LogRecord[] | null> {
  const texts = answer.frame.message.content.map((block) =>
    block.type === 'text' ? block.text : '',
  );

  const text = texts.join('');
  const reply = text === '' ? [] : [buildKeptReply(loop, answer.request, text)];

  return writeStepRecords(loop, [buildMessageRecord(loop, answer), ...reply], {
    openRequest: answer.request,
  });
}
