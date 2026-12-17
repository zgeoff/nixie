import { expect, test } from 'bun:test';
import { parseRevokeInput } from './parse-revoke-input.ts';

test('it refuses a revoke with no session ID', () => {
  expect(parseRevokeInput({ clientActionID: 'act-1', callerSessionID: 's-1' })).toStrictEqual({
    kind: 'invalid',
    issue: 'set sessionID to a session that devices.list returned',
  });
});
