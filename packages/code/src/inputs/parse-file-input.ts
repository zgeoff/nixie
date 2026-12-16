import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { CodeFileInput } from '../types.ts';

export function parseFileInput(input: unknown): Parsed<CodeFileInput> {
  if (!isRecord(input) || typeof input['file'] !== 'string' || input['file'] === '') {
    return { kind: 'invalid', issue: "send { file } with a file's ID" };
  }

  return { kind: 'valid', input: { file: input['file'] } };
}
