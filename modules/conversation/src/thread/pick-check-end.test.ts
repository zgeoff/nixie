import { expect, test } from 'bun:test';
import { pickCheckEnd } from './pick-check-end.ts';
import type { CheckFacts } from './pick-check-end.ts';

// The facts of a check with nothing pending.
function setupTest(): CheckFacts {
  return { outcome: 'finished', openQuestions: 0, unread: 0, waits: 0, replyWaits: 0 };
}

test.each<[string, Partial<CheckFacts>, ReturnType<typeof pickCheckEnd>]>([
  ['finishes once a turn ends with nothing pending', {}, 'finished'],
  ['goes on while a card is open', { openQuestions: 1 }, 'goes-on'],
  ['goes on while a message is unread', { unread: 1 }, 'goes-on'],
  ['goes on while it waits for a trigger or a late answer', { waits: 1 }, 'goes-on'],
  ['goes on while it waits to hear back', { replyWaits: 1 }, 'goes-on'],
  ['goes on after an interrupted turn', { outcome: 'interrupted' }, 'goes-on'],
  ['fails with a failed turn', { outcome: 'failed', openQuestions: 1 }, 'failed'],
  ['fails at a turn limit', { outcome: 'limit' }, 'failed'],
])('it %s', (_name, facts, expected) => {
  expect(pickCheckEnd({ ...setupTest(), ...facts })).toBe(expected);
});
