import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { InboxInput } from '../types.ts';

export function parseInboxInput(input: unknown): Parsed<InboxInput> {
  const taskID = isRecord(input) ? input['taskID'] : undefined;
  const after = isRecord(input) ? input['afterMessageID'] : undefined;

  if (typeof taskID !== 'string' || taskID === '') {
    return { kind: 'invalid', issue: 'set taskID' };
  }

  if (after !== null && typeof after !== 'string') {
    return { kind: 'invalid', issue: 'set afterMessageID to a message ID or null' };
  }

  return { kind: 'valid', input: { taskID, afterMessageID: after } };
}
