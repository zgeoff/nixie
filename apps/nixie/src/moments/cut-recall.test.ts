import { expect, test } from 'bun:test';
import { cutRecall } from './cut-recall.ts';

test.each([
  [
    'a recall',
    {
      kind: 'recalled',
      items: [{ itemID: 'mem_4k2p', shortID: 'mem_4k2p', version: 2, text: 'Beans like shade.' }],
      missing: ['mem_7q3n'],
      leftOut: ['mem_9x8y'],
      after: null,
    },
    {
      items: [{ itemID: 'mem_4k2p', version: 2 }],
      missing: ['mem_7q3n'],
      leftOut: ['mem_9x8y'],
      after: null,
    },
  ],
  [
    'a page of one topic',
    {
      kind: 'topic',
      lines: [{ itemID: 'mem_4k2p', gist: 'Shade', topic: 'beans', version: 1 }],
      total: 7,
      after: '1',
    },
    { lines: [{ itemID: 'mem_4k2p', version: 1 }], total: 7, after: '1' },
  ],
  [
    'the list of topics',
    { kind: 'topics', topics: [{ topic: 'beans', count: 7 }], total: 1, after: null },
    { total: 1, after: null },
  ],
])('it keeps the IDs and versions of %s, and none of its words', (_name, shown, kept) => {
  const cut = cutRecall(`${JSON.stringify(shown)}\nBeans like shade.`);

  expect(JSON.parse(cut ?? 'null')).toStrictEqual(kept);
});

test('it keeps nothing of a result that it cannot read as a recall', () => {
  const cut = cutRecall('Beans like shade.');

  expect(cut).toBeNull();
});
