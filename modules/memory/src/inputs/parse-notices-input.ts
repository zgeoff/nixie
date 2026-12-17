import type { Parsed } from '@heynixie/core';
import { DEFAULT_NOTICE_LIMIT, MAX_NOTICE_LIMIT } from '../constants.ts';
import type { NoticesInput } from '../types.ts';

export function parseNoticesInput(input: unknown): Parsed<NoticesInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object, such as {} or { limit }' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'limit');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; this takes only limit` };
  }

  const limit = 'limit' in input ? input.limit : DEFAULT_NOTICE_LIMIT;

  if (
    typeof limit !== 'number' ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_NOTICE_LIMIT
  ) {
    return { kind: 'invalid', issue: `set limit to a whole number from 1 to ${MAX_NOTICE_LIMIT}` };
  }

  return { kind: 'valid', input: { limit } };
}
