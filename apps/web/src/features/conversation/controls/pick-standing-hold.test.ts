import { expect, test } from 'bun:test';
import { collectHoldSubjects } from './collect-hold-subjects.ts';
import { pickStandingHold } from './pick-standing-hold.ts';

test('it picks the hold of the conversation before a pause of all of nixie', () => {
  const hold = pickStandingHold(
    [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 2000,
      },
      {
        subject: { type: 'threads.thread', id: 'conversation' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
    ],
    collectHoldSubjects('conversation', ['conversation']),
  );

  expect(hold).toStrictEqual({ on: 'thread', sinceMs: 1000 });
});

test('it picks a pause of all of nixie when the conversation has no hold', () => {
  const hold = pickStandingHold(
    [
      {
        subject: { type: 'threads.thread', id: 'thread-1' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 2000,
      },
    ],
    collectHoldSubjects('conversation', ['conversation']),
  );

  expect(hold).toStrictEqual({ on: 'nixie', sinceMs: 2000 });
});

test('it picks no hold for a restored store that is paused too', () => {
  const everything = { type: 'kernel.everything', id: 'everything' };

  const hold = pickStandingHold(
    [
      { subject: everything, reason: 'kernel.paused', sinceMs: 1000 },
      { subject: everything, reason: 'kernel.restored', sinceMs: 2000 },
    ],
    collectHoldSubjects('conversation', ['conversation']),
  );

  expect(hold).toBeNull();
});

test('it picks no hold for a restored store, which lets no thread through', () => {
  const hold = pickStandingHold(
    [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.restored',
        sinceMs: 2000,
      },
    ],
    collectHoldSubjects('conversation', ['conversation']),
  );

  expect(hold).toBeNull();
});

test('it picks the hold of an ordinary thread, and never that of another', () => {
  const holds = [
    {
      subject: { type: 'conversation.thread', id: 'conversation' },
      reason: 'kernel.paused',
      sinceMs: 1000,
    },
    {
      subject: { type: 'conversation.thread', id: 'orchard' },
      reason: 'kernel.paused',
      sinceMs: 2000,
    },
  ];

  expect(pickStandingHold(holds, collectHoldSubjects('orchard', []))).toStrictEqual({
    on: 'thread',
    sinceMs: 2000,
  });
});
