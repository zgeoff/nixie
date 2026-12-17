import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { IssueCodeInput } from '../types.ts';
import { findUnknownField } from './find-unknown-field.ts';
import { pickTextField } from './pick-text-field.ts';

const FIELDS = ['clientActionID', 'callerSessionID'] as const;

export function parseIssueCodeInput(input: unknown): Parsed<IssueCodeInput> {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send an object with clientActionID, callerSessionID' };
  }

  const unknown = findUnknownField(input, FIELDS);

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; send only clientActionID, callerSessionID`,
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

  return { kind: 'valid', input: { clientActionID, callerSessionID } };
}
