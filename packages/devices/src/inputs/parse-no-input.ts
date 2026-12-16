import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { NoInput } from '../types.ts';

export function parseNoInput(input: unknown): Parsed<NoInput> {
  return isRecord(input) && Object.keys(input).length === 0
    ? { kind: 'valid', input: {} }
    : { kind: 'invalid', issue: 'send an empty object' };
}
