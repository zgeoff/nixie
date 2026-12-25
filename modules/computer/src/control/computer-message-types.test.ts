import { expect, test } from 'bun:test';
import { COMPUTER_MESSAGE_TYPES } from './computer-message-types.ts';

test('it shows a hand-back as work, which starts a turn', () => {
  const shownAs = COMPUTER_MESSAGE_TYPES.handedBack.pickShownAs({
    ownerName: 'Marlow',
    how: 'handed-back',
    minutes: 2,
    hasRestarted: false,
  });

  expect(shownAs).toBe('computer');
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
