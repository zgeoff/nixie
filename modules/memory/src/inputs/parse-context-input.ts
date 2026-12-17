import type { Parsed } from '@heynixie/core';
import { MAX_ID_LENGTH, MAX_QUERY_LENGTH } from '../constants.ts';
import type { ContextInput } from '../types.ts';

// A turn's text longer than a query keeps its end, which is the newest part of the turn.
export function parseContextInput(input: unknown): Parsed<ContextInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with threadID and text' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'threadID' && field !== 'text');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; context takes only threadID and text` };
  }

  if (
    !('threadID' in input) ||
    typeof input.threadID !== 'string' ||
    input.threadID === '' ||
    input.threadID.length > MAX_ID_LENGTH
  ) {
    return { kind: 'invalid', issue: 'set threadID to the ID of the thread the turn belongs to' };
  }

  if (!('text' in input) || typeof input.text !== 'string') {
    return { kind: 'invalid', issue: 'set text to the text of the turn' };
  }

  return {
    kind: 'valid',
    input: { threadID: input.threadID, text: input.text.slice(-MAX_QUERY_LENGTH) },
  };
}
