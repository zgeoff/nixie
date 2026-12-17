import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { SignOutInput } from '../types.ts';
import { findUnknownField } from './find-unknown-field.ts';
import { pickTextField } from './pick-text-field.ts';

const FIELDS = ['sessionID'] as const;

export function parseSignOutInput(input: unknown): Parsed<SignOutInput> {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send an object with sessionID' };
  }

  const unknown = findUnknownField(input, FIELDS);

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; send only sessionID` };
  }

  const sessionID = pickTextField(input, 'sessionID', 200);

  if (sessionID === null) {
    return { kind: 'invalid', issue: 'set sessionID to the session that signs out' };
  }

  return { kind: 'valid', input: { sessionID } };
}
