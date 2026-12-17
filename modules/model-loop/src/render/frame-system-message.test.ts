import { expect, test } from 'bun:test';
import { frameSystemMessage, isSummaryText } from './frame-system-message.ts';

test('#frameSystemMessage renders the type, the ID on both tags, the time and the body', () => {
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

test.each([
  {
    title: 'a summary element',
    text: '<system-message type="summary" id="a" at="b">\nx',
    is: true,
  },
  {
    title: 'another element',
    text: '<system-message type="reminders" id="a" at="b">\nx',
    is: false,
  },
  { title: 'plain text', text: 'summary', is: false },
])('#isSummaryText says $is for $title', (row) => {
  expect(isSummaryText(row.text)).toBe(row.is);
});
