import type { Parsed } from '@heynixie/core';
import { MAX_ID_LENGTH } from '../constants.ts';
import type { UndoInput } from '../types.ts';

export function parseUndoInput(input: unknown): Parsed<UndoInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with notice' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'notice');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; this takes only notice` };
  }

  if (
    !('notice' in input) ||
    typeof input.notice !== 'string' ||
    input.notice === '' ||
    input.notice.length > MAX_ID_LENGTH
  ) {
    return { kind: 'invalid', issue: 'set notice to the noticeID that memory.notices showed' };
  }

  return { kind: 'valid', input: { notice: input.notice } };
}
