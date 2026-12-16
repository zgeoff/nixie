import { expect, test } from 'bun:test';
import { formatCall, formatTurnActivity, formatTurnEnd } from './format-turn-activity.ts';

test.each([
  [{ turnID: 'turn-1', text: '', calls: [] }, 'Thinking…'],
  [{ turnID: 'turn-1', text: 'Your', calls: [] }, 'Writing…'],
  [
    { turnID: 'turn-1', text: '', calls: [{ name: 'memory_recall', outcome: null }] },
    'Using memory_recall…',
  ],
  [
    { turnID: 'turn-1', text: 'So', calls: [{ name: 'memory_recall', outcome: 'done' }] },
    'Writing…',
  ],
] as const)('#formatTurnActivity describes a running turn as %o', (turn, expected) => {
  expect(formatTurnActivity(turn)).toBe(expected);
});

test('#formatTurnActivity says nothing while no turn runs', () => {
  expect(formatTurnActivity(null)).toBeNull();
});

test.each([
  ['held', 'notes_write: waits for your approval'],
  ['denied', 'notes_write: refused by a rule'],
  ['done', 'notes_write: done'],
  ['gated', 'notes_write: did not run'],
] as const)('#formatCall describes a %s call', (outcome, expected) => {
  expect(formatCall({ name: 'notes_write', outcome })).toBe(expected);
});

test.each([
  ['finished', null],
  ['interrupted', 'You stopped this turn.'],
  ['failed', null],
  ['limit', 'nixie stopped this turn at its limit of model requests. Send a message to go on.'],
] as const)('#formatTurnEnd describes a %s turn', (outcome, expected) => {
  expect(formatTurnEnd({ turnID: 'turn-1', outcome, calls: [], afterMessageID: null })).toBe(
    expected,
  );
});
