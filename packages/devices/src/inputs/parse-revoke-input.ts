import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { RevokeInput } from '../types.ts';
import { findUnknownField } from './find-unknown-field.ts';
import { pickTextField } from './pick-text-field.ts';

const FIELDS = ['clientActionID', 'callerSessionID', 'sessionID'] as const;

export function parseRevokeInput(input: unknown): Parsed<RevokeInput> {
  if (!isRecord(input)) {
    return {
      kind: 'invalid',
      issue: 'send an object with clientActionID, callerSessionID, sessionID',
    };
  }

  const unknown = findUnknownField(input, FIELDS);

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; send only clientActionID, callerSessionID, sessionID`,
    };
  }

  const clientActionID = pickTextField(input, 'clientActionID', 200);

  if (clientActionID === null) {
    return {
      kind: 'invalid',
      issue: 'set clientActionID to a new ID for each action, and the same ID on a retry',
    };
  }

  const callerSessionID = pickTextField(input, 'callerSessionID', 200);

  if (callerSessionID === null) {
    return { kind: 'invalid', issue: 'set callerSessionID to the session that asks' };
  }

  const sessionID = pickTextField(input, 'sessionID', 200);

  if (sessionID === null) {
    return { kind: 'invalid', issue: 'set sessionID to a session that devices.list returned' };
  }

  return { kind: 'valid', input: { clientActionID, callerSessionID, sessionID } };
}
