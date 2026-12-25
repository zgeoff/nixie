import { expect, test } from 'bun:test';
import { pickNoticeWords } from './pick-notice-words.ts';

test.each([
  {
    title: 'the name and the trigger of a change',
    kind: 'changed' as const,
    words: { name: 'Seed order', brief: 'Order seeds.', when: { on: 'time.at', match: 9 } },
    shown: { name: 'Seed order', isUnreadable: false, when: { on: 'time.at', match: 9 } },
  },
  {
    title: 'no trigger for a task that was stopped',
    kind: 'removed' as const,
    words: { name: 'Seed order', brief: 'Order seeds.', when: { on: 'time.at', match: 9 } },
    shown: { name: 'Seed order', isUnreadable: false, when: null },
  },
  {
    title: 'a change whose words are damaged as unreadable',
    kind: 'changed' as const,
    words: null,
    shown: { name: null, isUnreadable: true, when: null },
  },
])('it shows $title', (row) => {
  expect(pickNoticeWords(row.kind, row.words)).toStrictEqual(row.shown);
});
