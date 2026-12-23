import { expect, test } from 'bun:test';
import { parseUnsentMessage } from './parse-unsent-message.ts';
import { pickUnsentState } from './pick-unsent-state.ts';

test.each([
  { name: 'a new message', change: {}, looked: ['press-1'], state: 'waiting' },
  {
    name: 'one 2 minutes old',
    change: { writtenAtMs: 880_000 },
    looked: ['press-1'],
    state: 'waiting',
  },
  {
    name: 'one over 2 minutes old that nixie never began',
    change: { writtenAtMs: 879_999 },
    looked: ['press-1'],
    state: 'held',
  },
  {
    name: 'an old one that nixie was not asked about yet',
    change: { writtenAtMs: 879_999 },
    looked: [],
    state: 'waiting',
  },
  {
    name: 'an old one you pressed Send on',
    change: { writtenAtMs: 879_999, isChosen: true },
    looked: ['press-1'],
    state: 'waiting',
  },
  {
    name: 'one with no written time',
    change: { writtenAtMs: null },
    looked: ['press-1'],
    state: 'held',
  },
  {
    name: 'one of another session',
    change: { sessionID: 'session-2' },
    looked: [],
    state: 'held',
  },
  {
    name: 'a refused one of another session',
    change: { sessionID: 'session-2', refusal: { kind: 'refused', reason: 'quiet hours' } },
    looked: [],
    state: 'held',
  },
  {
    name: 'one nixie refused',
    change: { refusal: { kind: 'maybe-sent', reason: 'it stopped partway' } },
    looked: ['press-1'],
    state: 'maybe-sent',
  },
])('it says that $name is $state', (row) => {
  const message = parseUnsentMessage(
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_000_000,
      ...row.change,
    }),
  );

  expect(
    message &&
      pickUnsentState(message, {
        sessionID: 'session-1',
        nowMs: 1_000_000,
        looked: new Set(row.looked),
      }),
  ).toBe(row.state);
});
