import { expect, test } from 'bun:test';
import { formatCall, formatTurnActivity, formatTurnEnd } from './format-turn-activity.ts';

test.each([
  [{ turnID: 'turn-1', text: '', calls: [] }, 'Thinking…'],
  [{ turnID: 'turn-1', text: 'Your', calls: [] }, 'Writing…'],
  [
    { turnID: 'turn-1', text: '', calls: [{ name: 'garden_recall', outcome: null }] },
    'Using garden_recall…',
  ],
  [
    { turnID: 'turn-1', text: 'So', calls: [{ name: 'garden_recall', outcome: 'done' }] },
    'Writing…',
  ],
] as const)('#formatTurnActivity describes a running turn as %o', (turn, expected) => {
  expect(formatTurnActivity(turn)).toBe(expected);
});

test('#formatTurnActivity says nothing while no turn runs', () => {
  expect(formatTurnActivity(null)).toBeNull();
});

test.each([
  ['asked', 'garden_water: waits for your approval'],
  ['denied', 'garden_water: refused by a rule'],
  ['done', 'garden_water: done'],
  ['gated', 'garden_water: did not run'],
  ['sending', 'garden_water: send started, see Activity'],
  ['sent', 'garden_water: send started, see Activity'],
  ['unknown', 'garden_water: may or may not have run'],
  ['unseen', 'garden_water: ended while this page was away, see Activity'],
] as const)('#formatCall describes a %s call', (outcome, expected) => {
  expect(formatCall({ name: 'garden_water', outcome })).toBe(expected);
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
