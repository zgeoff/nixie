import { expect, test } from 'bun:test';
import { COMPUTER_MESSAGE_TYPES } from './computer-message-types.ts';

test('it shows a hand-back as work, which starts a turn', () => {
  const shownAs = COMPUTER_MESSAGE_TYPES.handedBack.pickShownAs({
    ownerName: 'Marlow',
    how: 'handed-back',
    seconds: 120,
    hasRestarted: false,
  });

  expect(shownAs).toBe('computer');
});

test.each([
  [0, '0 sec'],
  [40, '40 sec'],
  [59, '59 sec'],
  [60, '1 min'],
  [170, '3 min'],
])('it says that a hold of %i seconds took %s', (seconds, duration) => {
  const words = COMPUTER_MESSAGE_TYPES.handedBack.formatWords?.({
    ownerName: 'Marlow',
    how: 'handed-back',
    seconds,
    hasRestarted: false,
  });

  expect(words).toBe(`Marlow handed the computer back after ${duration}.`);
});

test('it shows a view that opened as work, which starts a turn', () => {
  const shownAs = COMPUTER_MESSAGE_TYPES.watched.pickShownAs({
    ownerName: 'Marlow',
    isWatched: true,
  });

  expect(shownAs).toBe('computer');
});

test('it shows a take-over as news, which waits for the next turn', () => {
  const shownAs = COMPUTER_MESSAGE_TYPES.takenOver.pickShownAs({ ownerName: 'Marlow' });

  expect(shownAs).toBe('events');
});
