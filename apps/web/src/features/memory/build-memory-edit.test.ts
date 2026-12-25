import { expect, test } from 'bun:test';
import { buildMemoryEdit, toMemoryDraft } from './build-memory-edit.ts';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test.each([
  ['nothing you changed', {}, null],
  ['spaces alone', { text: 'Waters the ferns on Mondays ' }, null],
  [
    'a new topic and an end time',
    { topic: 'Balcony', until: '2027-05-08T09:30' },
    {
      itemID: 'item-1',
      version: 2,
      gist: 'fern watering',
      topic: 'Balcony',
      triggers: [],
      until: new Date('2027-05-08T09:30').getTime(),
    },
  ],
  [
    'new words, with every label',
    { text: 'Waters the ferns on Fridays', triggers: ' ferns \n\nwatering' },
    {
      itemID: 'item-1',
      version: 2,
      text: 'Waters the ferns on Fridays',
      gist: 'fern watering',
      topic: 'home/garden',
      triggers: ['ferns', 'watering'],
    },
  ],
])('it builds an edit from %s', (_case, typed, expected) => {
  const item = buildMockMemoryItem();

  expect(buildMemoryEdit(item, { ...toMemoryDraft(item), ...typed })).toStrictEqual(expected);
});

test('it drops the end time when you empty the field', () => {
  const item = buildMockMemoryItem({ untilMs: new Date('2027-05-08T09:30').getTime() });

  expect(buildMemoryEdit(item, { ...toMemoryDraft(item), until: '' })).toStrictEqual({
    itemID: 'item-1',
    version: 2,
    until: null,
  });
});
