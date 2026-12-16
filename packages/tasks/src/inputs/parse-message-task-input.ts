import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { MAX_MESSAGE_CHARACTERS } from '../constants.ts';
import type { MessageTaskInput } from '../types.ts';

export function parseMessageTaskInput(input: unknown): Parsed<MessageTaskInput> {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send an object with to and text' };
  }

  const to = typeof input['to'] === 'string' ? input['to'].trim() : '';
  const text = typeof input['text'] === 'string' ? input['text'].trim() : '';
  const wake = input['wake'];

  if (to === '') {
    return { kind: 'invalid', issue: 'set to to the ID of the task the message is for' };
  }

  if (text === '' || text.length > MAX_MESSAGE_CHARACTERS) {
    return {
      kind: 'invalid',
      issue: `set text to the message, in 1 to ${MAX_MESSAGE_CHARACTERS} characters`,
    };
  }

  if (wake !== undefined && typeof wake !== 'boolean') {
    return { kind: 'invalid', issue: 'set wake to true or false, or leave it out' };
  }

  return { kind: 'valid', input: wake === undefined ? { to, text } : { to, text, wake } };
}
