import { expect, test } from 'bun:test';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickWriteRefusal } from './pick-write-refusal.ts';

test.each([
  [
    { kind: 'stale', name: 'kites', version: 'v-2' },
    { kind: 'stale', version: 'v-2' },
  ],
  [
    { kind: 'stale', name: 'kites', version: null },
    { kind: 'stale', version: null },
  ],
  [
    { kind: 'refused', problems: ['a', 'b'] },
    { kind: 'problems', problems: ['a', 'b'] },
  ],
  [{ kind: 'unchanged', name: 'kites', version: 'v-2' }, { kind: 'failed' }],
] as const)('#pickWriteRefusal reads %o as %o', (refusal, expected) => {
  const error = new ActionFailureError('skills.write', {
    kind: 'refused',
    actionID: 'action-1',
    refusal,
  });

  expect(pickWriteRefusal(error)).toStrictEqual<unknown>(expected);
});

test('#pickWriteRefusal reads a call that never reached nixie as failed', () => {
  expect(pickWriteRefusal(new TypeError('Failed to fetch'))).toStrictEqual({ kind: 'failed' });
});
