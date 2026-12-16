import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { ListTasksInput } from '../types.ts';

export function parseListTasksInput(input: unknown): Parsed<ListTasksInput> {
  const include = isRecord(input) ? input['include'] : undefined;

  if (include === undefined || include === 'running' || include === 'all') {
    return { kind: 'valid', input: include === undefined ? {} : { include } };
  }

  return { kind: 'invalid', issue: 'set include to running or all, or leave it out' };
}
