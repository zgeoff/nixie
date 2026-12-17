import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { ListJobsInput } from '../types.ts';

export function parseListJobsInput(input: unknown): Parsed<ListJobsInput> {
  const include = isRecord(input) ? input['include'] : undefined;

  if (include === undefined) {
    return { kind: 'valid', input: {} };
  }

  return include === 'scheduled' || include === 'all'
    ? { kind: 'valid', input: { include } }
    : { kind: 'invalid', issue: 'set include to scheduled or all, or leave it out' };
}
