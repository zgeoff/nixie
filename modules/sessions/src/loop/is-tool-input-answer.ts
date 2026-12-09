import type { LogRecord } from '@heynixie/log/records';
import { isAnswerToKey, toolFieldsSchema } from '@heynixie/models';

// Takes a tool's model.input_added record and the call key its payload names. The record answers
// that call only when its result names the same call, as the input sent to the model counts it. A
// record whose key a forget removed still answers, because nothing is left to check it against.
export function isToolInputAnswer(record: LogRecord, callKey: string): boolean {
  if (record.erasable.status !== 'readable') {
    return true;
  }

  return isAnswerToKey(callKey, toolFieldsSchema.parse(record.erasable.fields).messages);
}
