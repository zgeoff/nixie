import { expect, test } from 'bun:test';
import { renderNoticeText } from './render-notice-text';

test.each([
  { count: 4, sentence: 'private', text: 'Open nixie for an update.' },
  { count: 3, sentence: 'items', text: 'nixie has 3 things for you.' },
  { count: 1, sentence: 'items', text: 'nixie has 1 thing for you.' },
  { count: 0, sentence: 'nothing', text: 'Nothing waits for you now.' },
  {
    count: 2,
    sentence: 'stop',
    text: 'Model spending stopped, and every task is paused. 2 things wait for you.',
  },
  {
    count: 1,
    sentence: 'stop',
    text: 'Model spending stopped, and every task is paused. 1 thing waits for you.',
  },
  { count: 0, sentence: 'ring', text: 'nixie is calling' },
] as const)('it renders the $sentence sentence with a count of $count', (row) => {
  expect(renderNoticeText({ count: row.count, sentence: row.sentence })).toBe(row.text);
});
