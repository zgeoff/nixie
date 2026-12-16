import { expect, test } from 'bun:test';
import type { CallResult } from '@heynixie/core';
import type { CheckedSession } from './pick-checked-session.ts';
import { pickCheckedSession } from './pick-checked-session.ts';

test.each<{ name: string; result: CallResult<unknown>; kind: CheckedSession['kind'] }>([
  {
    name: 'a live session',
    result: { kind: 'done', value: { kind: 'live', sessionID: 's-1' } },
    kind: 'live',
  },
  {
    name: 'a refused token',
    result: { kind: 'done', value: { kind: 'refused' } },
    kind: 'refused',
  },
  { name: 'a stopping host', result: { kind: 'stopped' }, kind: 'stopped' },
  { name: 'a failed check', result: { kind: 'failed', reason: 'disk full' }, kind: 'failed' },
  { name: 'a denied check', result: { kind: 'denied', reason: 'no' }, kind: 'failed' },
  {
    name: 'an answer of another shape',
    result: { kind: 'done', value: { kind: 'maybe' } },
    kind: 'failed',
  },
])('it reads $name as $kind', (row) => {
  expect(pickCheckedSession(row.result).kind).toBe(row.kind);
});
