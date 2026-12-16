import type { Parsed } from '@heynixie/core';
import type { ListRemindersInput } from '../types.ts';

export function parseListRemindersInput(input: unknown): Parsed<ListRemindersInput> {
  if (input === undefined) {
    return { kind: 'valid', input: { include: 'upcoming' } };
  }

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object, optionally with include' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'include');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; list takes only include` };
  }

  if (!('include' in input) || input.include === undefined) {
    return { kind: 'valid', input: { include: 'upcoming' } };
  }

  if (input.include !== 'upcoming' && input.include !== 'all') {
    return { kind: 'invalid', issue: "set include to 'upcoming' or 'all'" };
  }

  return { kind: 'valid', input: { include: input.include } };
}
