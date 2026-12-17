import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { ForgetRunInput } from '../types.ts';

export function parseForgetRunInput(input: unknown): Parsed<ForgetRunInput> {
  if (!isRecord(input) || typeof input['run'] !== 'string' || input['run'] === '') {
    return { kind: 'invalid', issue: "send { run } with a code run's ID" };
  }

  return { kind: 'valid', input: { run: input['run'] } };
}
