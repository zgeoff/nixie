import { expect, test } from 'bun:test';
import { pickLateNoticeText } from './pick-late-notice-text.ts';

test.each([
  ['done', 'Your call to garden.prune that waited for the owner was approved, and it ran.'],
  [
    'sending',
    'Your call to garden.prune that waited for the owner was approved. It is still being sent. You hear how it went when it ends.',
  ],
  [
    'failed',
    'Your call to garden.prune that waited for the owner was approved, but it failed when it ran.',
  ],
  [
    'invalid',
    'Your call to garden.prune that waited for the owner was approved, but its input was refused when it ran.',
  ],
  [
    'denied',
    "Your call to garden.prune that waited for the owner was approved, but the owner's rules now refuse it, so it did not run.",
  ],
  [
    'rejected',
    'Your call to garden.prune that waited for the owner was rejected by the owner, so it did not run.',
  ],
  [
    'withdrawn',
    'Your call to garden.prune that waited for the owner no longer waits: it was withdrawn before the owner decided, so it did not run.',
  ],
] as const)('it words a held call that settled as %s in one sentence', (kind, expected) => {
  expect(pickLateNoticeText('garden.prune', kind, 'Robin')).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});

test.each([
  ['Robin', 'Your call to garden.prune expired before Robin decided, so it did not run.'],
  [null, 'Your call to garden.prune expired before the owner decided, so it did not run.'],
] as const)('it words an expired held call for the owner named %p', (ownerName, expected) => {
  expect(pickLateNoticeText('garden.prune', 'expired', ownerName)).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});

test.each(['sent', 'refused', 'unreachable', 'revoked', 'diverged'] as const)(
  'it leaves a late %s result to the regular tools wording',
  (kind) => {
    expect(pickLateNoticeText('garden.post', kind, 'Robin')).toStrictEqual({ kind: 'result' });
  },
);

test.each(['asked', 'stopped'] as const)(
  'it waits on an action whose result is still %s',
  (kind) => {
    expect(pickLateNoticeText('garden.prune', kind, 'Robin')).toStrictEqual({
      kind: 'wait',
      reason: 'the action has not settled yet',
    });
  },
);
