import { expect, test } from 'bun:test';
import { buildLateResult } from '../test-utils/build-late-result.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';

function setupTest() {
  return { ownerName: 'Robin', formatTime: () => '9 May at 09:00' };
}

test.each([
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
  expect(
    pickLateNoticeText({ operation: 'garden.prune', result: buildLateResult(kind) }, setupTest()),
  ).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});

test.each([
  ['Robin', 'Your call to garden.prune expired before Robin decided, so it did not run.'],
  [null, 'Your call to garden.prune expired before the owner decided, so it did not run.'],
] as const)('it words an expired held call for the owner named %p', (ownerName, expected) => {
  expect(
    pickLateNoticeText(
      { operation: 'garden.prune', result: buildLateResult('expired') },
      { ...setupTest(), ownerName },
    ),
  ).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});

test.each(['done', 'sent', 'refused', 'unreachable', 'revoked', 'diverged'] as const)(
  'it leaves a late %s result to the regular tools wording',
  (kind) => {
    expect(
      pickLateNoticeText({ operation: 'garden.post', result: buildLateResult(kind) }, setupTest()),
    ).toStrictEqual({ kind: 'result' });
  },
);

test.each(['asked', 'stopped'] as const)(
  'it waits on an action whose result is still %s',
  (kind) => {
    expect(
      pickLateNoticeText({ operation: 'garden.prune', result: buildLateResult(kind) }, setupTest()),
    ).toStrictEqual({
      kind: 'wait',
      reason: 'the action has not settled yet',
    });
  },
);

test('it gives the words the owner wrote beside a no', () => {
  const result = { ...buildLateResult('rejected'), note: 'Wait for the frost.' };

  expect(pickLateNoticeText({ operation: 'garden.prune', result }, setupTest())).toStrictEqual({
    kind: 'text',
    text: 'Your call to garden.prune that waited for the owner was rejected by the owner, so it did not run. Wait for the frost.',
  });
});

test.each([
  [
    { untilMs: 5, isBack: false, note: 'Ask me then.' },
    'Deferred `q7` until 9 May at 09:00. It is not answered yet. Ask me then.',
  ],
  [{ untilMs: 5, isBack: true }, 'The deferred proposal `q7` is waiting for an answer again.'],
] as const)('it words a question the owner put off, as %p', (later, expected) => {
  const result = buildLateResult('asked');

  expect(
    pickLateNoticeText({ operation: 'garden.prune', result, later }, setupTest()),
  ).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});
