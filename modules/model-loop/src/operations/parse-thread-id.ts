import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';

export function parseThreadID(input: unknown): Parsed<string> {
  const threadID = isRecord(input) ? input['threadID'] : undefined;

  if (typeof threadID !== 'string' || threadID === '') {
    return { kind: 'invalid', issue: 'set threadID to the thread, such as conversation' };
  }

  return { kind: 'valid', input: threadID };
}
