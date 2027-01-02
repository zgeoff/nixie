import { expect, test } from 'bun:test';
import { pickStandingHold } from './pick-standing-hold.ts';

test('it picks the hold of the thread before a pause of all of nixie', () => {
  const hold = pickStandingHold(
    [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 2000,
      },
      {
        subject: { type: 'conversation.thread', id: 'orchard' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
    ],
    { threadID: 'orchard', inboxIDs: [] },
  );

  expect(hold).toStrictEqual({ on: 'thread', sinceMs: 1000 });
});

test('it picks a pause of all of nixie when the thread has no hold', () => {
  const hold = pickStandingHold(
    [
      {
        subject: { type: 'conversation.thread', id: 'meadow' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 2000,
      },
    ],
    { threadID: 'orchard', inboxIDs: [] },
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
    { threadID: 'orchard', inboxIDs: [] },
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
    { threadID: 'orchard', inboxIDs: [] },
  );

  expect(hold).toBeNull();
});

test('it picks the hold of the thread, and never that of another', () => {
  const holds = [
    {
      subject: { type: 'conversation.thread', id: 'meadow' },
      reason: 'kernel.paused',
      sinceMs: 1000,
    },
    {
      subject: { type: 'conversation.thread', id: 'orchard' },
      reason: 'kernel.paused',
      sinceMs: 2000,
    },
  ];

  expect(pickStandingHold(holds, { threadID: 'orchard', inboxIDs: [] })).toStrictEqual({
    on: 'thread',
    sinceMs: 2000,
  });
});
