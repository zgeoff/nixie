import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { CheckTokenInput } from '../types.ts';
import { findUnknownField } from './find-unknown-field.ts';
import { pickTextField } from './pick-text-field.ts';

const FIELDS = ['token'] as const;

export function parseCheckTokenInput(input: unknown): Parsed<CheckTokenInput> {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send an object with token' };
  }

  const unknown = findUnknownField(input, FIELDS);

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; send only token` };
  }

  const token = pickTextField(input, 'token', 200);

  if (token === null) {
    return { kind: 'invalid', issue: 'set token to the session token the request carried' };
  }

  return { kind: 'valid', input: { token } };
}
