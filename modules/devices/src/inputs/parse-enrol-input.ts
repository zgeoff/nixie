import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { EnrolInput } from '../types.ts';
import { findUnknownField } from './find-unknown-field.ts';
import { pickTextField } from './pick-text-field.ts';

const FIELDS = ['clientActionID', 'code', 'deviceName'] as const;

export function parseEnrolInput(input: unknown): Parsed<EnrolInput> {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send an object with clientActionID, code, deviceName' };
  }

  const unknown = findUnknownField(input, FIELDS);

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; send only clientActionID, code, deviceName`,
    };
  }

  const clientActionID = pickTextField(input, 'clientActionID', 200);

  if (clientActionID === null) {
    return {
      kind: 'invalid',
      issue: 'set clientActionID to a new ID for each action, and the same ID on a retry',
    };
  }

  const code = pickTextField(input, 'code', 100);

  if (code === null) {
    return { kind: 'invalid', issue: 'set code to the enrolment code, as typed' };
  }

  const deviceName = pickTextField(input, 'deviceName', 100);

  if (deviceName === null) {
    return { kind: 'invalid', issue: 'set deviceName to a name of 1 to 100 characters' };
  }

  return { kind: 'valid', input: { clientActionID, code, deviceName } };
}
