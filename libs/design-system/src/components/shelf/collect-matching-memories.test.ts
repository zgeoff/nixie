import { expect, test } from 'bun:test';
import { collectMatchingMemories } from './collect-matching-memories.ts';

test.each([
  { case: 'a title in another case', ids: ['fern'], words: 'FERN' },
  { case: 'words with spaces at the ends', ids: ['fern'], words: '  fern  ' },
  { case: 'words in the whole memory alone', ids: ['bins'], words: 'tuesday' },
  { case: 'words that nothing holds', ids: [], words: 'piano' },
  { case: 'no words', ids: ['fern', 'bins'], words: '' },
])('it finds $case', (row) => {
  const memories = [
    {
      id: 'fern',
      isPinned: false,
      owner: 'user' as const,
      source: 'You told me on 2 March',
      text: 'It likes water twice a week.',
      title: 'Waters the fern',
      words: 'the fern wants water twice a week',
    },
    {
      id: 'bins',
      isPinned: false,
      owner: 'nixie' as const,
      source: 'I worked it out',
      text: 'The bins go out on Tuesday night.',
      title: 'Bin night',
      words: 'bins are out again',
    },
  ];

  expect(collectMatchingMemories(memories, row.words).map((memory) => memory.id)).toStrictEqual([
    ...row.ids,
  ]);
});
