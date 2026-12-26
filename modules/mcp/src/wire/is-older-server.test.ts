import { expect, test } from 'bun:test';
import { isOlderServer } from './is-older-server.ts';

test.each([
  ['a listing', { kind: 'result', result: {} }, false],
  ['a 400 with no error of the protocol', { kind: 'status', status: 400, error: null }, true],
  ['a 404', { kind: 'status', status: 404, error: null }, true],
  [
    'a 400 of an older server',
    { kind: 'status', status: 400, error: { code: -32_000, message: 'no' } },
    true,
  ],
  ['a wrong key', { kind: 'status', status: 401, error: { code: -32_000, message: 'no' } }, false],
  ['a key with too few rights', { kind: 'status', status: 403, error: null }, false],
  ['a server that broke', { kind: 'status', status: 500, error: null }, false],
  ['a redirect', { kind: 'status', status: 307, error: null }, false],
  ['an error reply', { kind: 'error', error: { code: -32_601, message: 'no' } }, true],
  [
    'headers that the current form refuses',
    { kind: 'status', status: 400, error: { code: -32_020, message: 'no' } },
    false,
  ],
  [
    'a client that can do too little',
    { kind: 'error', error: { code: -32_021, message: 'no' } },
    false,
  ],
  [
    'a server that lists an older version',
    {
      kind: 'status',
      status: 400,
      error: { code: -32_022, message: 'no', data: { supported: ['2025-06-18'] } },
    },
    true,
  ],
  [
    'a server that lists no version that nixie speaks',
    {
      kind: 'status',
      status: 400,
      error: { code: -32_022, message: 'no', data: { supported: ['2031-01-01'] } },
    },
    false,
  ],
  [
    'a server that lists no versions',
    { kind: 'error', error: { code: -32_022, message: 'no' } },
    false,
  ],
] as const)('it reads %s', (_name, answer, isOlder) => {
  expect(isOlderServer(answer)).toBe(isOlder);
});
