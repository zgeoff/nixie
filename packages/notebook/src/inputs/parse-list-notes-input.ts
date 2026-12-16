import type { Parsed } from '@heynixie/core';
import type { ListNotesInput } from '../types.ts';

export function parseListNotesInput(input: unknown): Parsed<ListNotesInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object, empty or with include' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'include');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; list takes only include` };
  }

  if (!('include' in input)) {
    return { kind: 'valid', input: {} };
  }

  if (input.include !== 'current' && input.include !== 'all') {
    return { kind: 'invalid', issue: "set include to 'current' or 'all'" };
  }

  return { kind: 'valid', input: { include: input.include } };
}
