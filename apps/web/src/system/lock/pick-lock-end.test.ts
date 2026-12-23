import { expect, test } from 'bun:test';
import { pickLockEnd } from './pick-lock-end.ts';

test.each<[string, Parameters<typeof pickLockEnd>[0], ReturnType<typeof pickLockEnd>]>([
  ['a stop, so the lock goes out again', { kind: 'stopped', hasBegun: false }, { kind: 'stopped' }],
  [
    'a rule that refuses it',
    {
      kind: 'denied',
      actionID: 'action-1',
      reason: { text: 'locks are off while the seeds dry', credits: [] },
    },
    {
      kind: 'refused',
      refusal: {
        kind: 'other',
        reason: 'A rule refuses this: locks are off while the seeds dry.',
      },
    },
  ],
  [
    'an answer that no lock gives',
    { kind: 'needs-tap', level: 'recent', hasPasskey: true },
    { kind: 'refused', refusal: { kind: 'other', reason: 'nixie answered nothing it could use.' } },
  ],
])('it tells what follows from %s', (_title, answer, end) => {
  expect(pickLockEnd(answer)).toStrictEqual(end);
});
