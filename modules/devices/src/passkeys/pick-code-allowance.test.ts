import { expect, test } from 'bun:test';
import { pickCodeAllowance } from './pick-code-allowance.ts';

test.each([
  { title: 'an unused code from the host', code: {}, allowance: 'allowed' },
  {
    title: 'the code that signed this browser in',
    code: { used_by: 'laptop' },
    allowance: 'allowed',
  },
  {
    title: 'a code from before nixie had kinds',
    code: { session_kind: null },
    allowance: 'allowed',
  },
  {
    title: 'a code that signed another browser in',
    code: { used_by: 'phone' },
    allowance: 'code-used',
  },
  {
    title: 'a code that added a passkey',
    code: { used_by: 'laptop', passkey_id: 'p-1' },
    allowance: 'code-used',
  },
  { title: 'no code', code: null, allowance: 'bad-code' },
  {
    title: 'a code that a browser made',
    code: { issued_by: 'owner', issued_on: 'phone' },
    allowance: 'bad-code',
  },
  {
    title: 'a code for a wall screen',
    code: { session_kind: 'screen' },
    allowance: 'bad-code',
  },
  {
    title: 'a code that lapsed',
    code: { expires_at_ms: 50 },
    allowance: 'bad-code',
  },
  { title: 'a code that ended', code: { ended_at_ms: 9 }, allowance: 'bad-code' },
] as const)('it answers $allowance to $title', (row) => {
  const code = {
    issued_by: null,
    issued_on: null,
    session_kind: 'app',
    expires_at_ms: 100,
    ended_at_ms: null,
    used_by: null,
    passkey_id: null,
    ...row.code,
  };

  const found = row.code === null ? undefined : code;

  const allowance = pickCodeAllowance(found, {
    sessionID: 'laptop',
    firstKind: 'app',
    nowMs: 50,
  });

  expect(allowance).toBe(row.allowance);
});
