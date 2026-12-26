import { expect, test } from 'bun:test';
import { frameSystemMessage } from './frame-system-message.ts';

test('it renders the type, the ID on both tags, the time and the body', () => {
  expect(
    frameSystemMessage({
      type: 'reminders',
      blockID: '3f9c0a1b2d4e',
      at: 'Tue 14 Oct, 22:50, Sydney',
      body: 'Water the ferns.',
    }),
  ).toBe(
    [
      '<system-message type="reminders" id="3f9c0a1b2d4e" at="Tue 14 Oct, 22:50, Sydney">',
      'Water the ferns.',
      '</system-message id="3f9c0a1b2d4e">',
    ].join('\n'),
  );
});
