import { expect, test } from 'bun:test';
import { buildLateResult } from '../test-utils/build-late-result.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';

function setupTest() {
  return {
    words: {
      ownerName: 'Robin',
      formatTime: (atMs: number) => `the time ${String(atMs)}`,
    },
  };
}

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
  const ctx = setupTest();
  const settled = { result: buildLateResult(kind), hasSend: false };

  expect(pickLateNoticeText('garden.prune', settled, ctx.words)).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});

test('it gives the owner note on a rejection word for word after the sentence', () => {
  const ctx = setupTest();
  const rejected = { ...buildLateResult('rejected'), note: 'Prune it in autumn instead.' };

  expect(
    pickLateNoticeText('garden.prune', { result: rejected, hasSend: false }, ctx.words),
  ).toStrictEqual({
    kind: 'text',
    text: 'Your call to garden.prune that waited for the owner was rejected by the owner, so it did not run. Prune it in autumn instead.',
  });
});

test('it words a call withdrawn because what it would use changed as withdrawn, with no reason', () => {
  const ctx = setupTest();

  const withdrawn = {
    ...buildLateResult('withdrawn'),
    by: { kind: 'changed', subject: { type: 'garden.bed', id: 'b-1' } },
  } as const;

  expect(
    pickLateNoticeText('garden.prune', { result: withdrawn, hasSend: false }, ctx.words),
  ).toStrictEqual({
    kind: 'text',
    text: 'Your call to garden.prune that waited for the owner no longer waits: it was withdrawn before the owner decided, so it did not run.',
  });
});

test.each([
  ['Robin', 'Your call to garden.prune expired before Robin decided, so it did not run.'],
  [null, 'Your call to garden.prune expired before the owner decided, so it did not run.'],
] as const)('it words an expired held call for the owner named %p', (ownerName, expected) => {
  const ctx = setupTest();
  const settled = { result: buildLateResult('expired'), hasSend: false };

  expect(pickLateNoticeText('garden.prune', settled, { ...ctx.words, ownerName })).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});

test.each([
  [
    'put off',
    { shortID: 'q7', untilMs: 5000, isBack: false },
    'Deferred `q7` until the time 5000. It is not answered yet.',
  ],
  [
    'put off with a note',
    { shortID: 'q7', untilMs: 5000, isBack: false, note: 'After the frost.' },
    'Deferred `q7` until the time 5000. It is not answered yet. After the frost.',
  ],
  [
    'back',
    { shortID: 'q7', untilMs: 5000, isBack: true },
    'The deferred proposal `q7` is waiting for an answer again.',
  ],
] as const)('it words a question the owner %s in v1 words', (_title, later, expected) => {
  const ctx = setupTest();
  const settled = { result: buildLateResult('asked'), hasSend: false, later };

  expect(pickLateNoticeText('garden.prune', settled, ctx.words)).toStrictEqual({
    kind: 'text',
    text: expected,
  });
});

test.each(['done', 'sent', 'refused', 'unreachable', 'revoked', 'diverged'] as const)(
  'it leaves the late %s result of a send to the regular tools wording',
  (kind) => {
    const ctx = setupTest();
    const settled = { result: buildLateResult(kind), hasSend: true };

    expect(pickLateNoticeText('garden.post', settled, ctx.words)).toStrictEqual({
      kind: 'result',
    });
  },
);

test.each(['asked', 'stopped'] as const)(
  'it waits on an action whose result is still %s',
  (kind) => {
    const ctx = setupTest();
    const settled = { result: buildLateResult(kind), hasSend: false };

    expect(pickLateNoticeText('garden.prune', settled, ctx.words)).toStrictEqual({
      kind: 'wait',
      reason: 'the action has not settled yet',
    });
  },
);
