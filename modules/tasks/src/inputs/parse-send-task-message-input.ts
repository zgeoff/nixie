import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { SendTaskMessageInput } from '../types.ts';
import { parseMessageTaskInput } from './parse-message-task-input.ts';

export function parseSendTaskMessageInput(input: unknown): Parsed<SendTaskMessageInput> {
  const from = isRecord(input) ? input['from'] : undefined;

  if (typeof from !== 'string' || from === '') {
    return { kind: 'invalid', issue: 'set from to the ID of the sending task' };
  }

  const parsed = parseMessageTaskInput(input);

  return parsed.kind === 'valid' ? { kind: 'valid', input: { ...parsed.input, from } } : parsed;
}
