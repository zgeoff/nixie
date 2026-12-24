import { expect, test } from 'bun:test';
import type { PastHold } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import { collectToldHolds } from './collect-told-holds.ts';
import type { UnreadMessage } from './types.ts';

interface ReadFacts {
  readonly turnID: string;
  readonly atMs: number;

  // When it was due, left out when the user wrote it.
  readonly wokeAtMs?: number;
}

function setupTest() {
  return {
    // A pause, or a hold on the thread alone, from 100 to 200.
    buildHold: (scope: PastHold['scope']): PastHold => ({
      subject: { type: 'garden.season', id: 'spring' },
      scope,
      sinceMs: 100,
      untilMs: 200,
    }),
    buildUnread: (from: 'user' | 'mail', wakesAtMs: number | null): UnreadMessage => ({
      messageID: 'message-1',
      seq: 1,
      atMs: 0,
      from: 'owner',
      text: 'The seeds shipped.',
      source: { type: 'threads.message', id: 'message-1' },
      wakesAtMs,
      isFromUser: from === 'user',
      endsBatch: false,
    }),

    // A message that a turn read.
    buildRead: (read: ReadFacts): LoopRecord => ({
      kind: 'input',
      wake: false,
      seq: 1,
      eventID: 'event-1',
      erased: false,
      messageID: 'message-1',
      source: { type: 'threads.message', id: 'message-1' },
      sentAtMs: 0,
      zone: 'UTC',
      ...read,
    }),
  };
}

test.each([
  { title: 'a pause', scope: 'all', runsWhileHeld: null, from: 'mail', isTold: true },
  { title: 'no pause', scope: 'all', runsWhileHeld: null, from: 'user', isTold: false },
  { title: 'a pause', scope: 'all', runsWhileHeld: 'user', from: 'mail', isTold: true },
  { title: 'no pause', scope: 'all', runsWhileHeld: 'user', from: 'user', isTold: false },
  { title: 'no pause', scope: 'all', runsWhileHeld: true, from: 'mail', isTold: false },
  { title: 'no hold', scope: 'cause', runsWhileHeld: 'user', from: 'user', isTold: false },
  { title: 'its own hold', scope: 'cause', runsWhileHeld: true, from: 'mail', isTold: true },
] as const)(
  'it tells of $title that a $from message waited behind, on a thread with runsWhileHeld $runsWhileHeld',
  (row) => {
    const ctx = setupTest();
    const hold = ctx.buildHold(row.scope);

    const told = collectToldHolds({
      holds: [hold],
      records: [],
      turnID: 'turn-1',
      messages: [ctx.buildUnread(row.from, 150)],
      runsWhileHeld: row.runsWhileHeld,
    });

    const expected = row.isTold ? [hold] : [];

    expect(told).toStrictEqual(expected);
  },
);

test.each([
  { title: 'came after the hold', wakesAtMs: 250 },
  { title: 'wakes nobody', wakesAtMs: null },
])('it leaves out a hold when the message $title', (row) => {
  const ctx = setupTest();

  const told = collectToldHolds({
    holds: [ctx.buildHold('all')],
    records: [],
    turnID: 'turn-1',
    messages: [ctx.buildUnread('mail', row.wakesAtMs)],
    runsWhileHeld: null,
  });

  expect(told).toStrictEqual([]);
});

test.each([
  {
    title: 'tells of a pause that the user talked through, once a mail was read in it',
    runsWhileHeld: 'user',
    read: { turnID: 'turn-0', atMs: 150, wokeAtMs: 120 },
    isTold: true,
  },
  {
    title: "leaves out a pause that the user talked through, with nobody else's message in it",
    runsWhileHeld: 'user',
    read: { turnID: 'turn-0', atMs: 150 },
    isTold: false,
  },
  {
    title: 'leaves out a pause that began after a mail was read',
    runsWhileHeld: 'user',
    read: { turnID: 'turn-0', atMs: 50, wokeAtMs: 40 },
    isTold: false,
  },
  {
    title: 'tells an open turn of a pause that cut it',
    runsWhileHeld: null,
    read: { turnID: 'turn-1', atMs: 50, wokeAtMs: 40 },
    isTold: true,
  },
  {
    title: "leaves out a pause that cut an open turn with nobody else's message in it",
    runsWhileHeld: null,
    read: { turnID: 'turn-1', atMs: 50 },
    isTold: false,
  },
  {
    title: 'leaves out a pause that cut no turn that is still open',
    runsWhileHeld: null,
    read: { turnID: 'turn-0', atMs: 50, wokeAtMs: 40 },
    isTold: false,
  },
] as const)('it $title', (row) => {
  const ctx = setupTest();
  const hold = ctx.buildHold('all');

  const told = collectToldHolds({
    holds: [hold],
    records: [ctx.buildRead(row.read)],
    turnID: 'turn-1',
    messages: [],
    runsWhileHeld: row.runsWhileHeld,
  });

  const expected = row.isTold ? [hold] : [];

  expect(told).toStrictEqual(expected);
});
