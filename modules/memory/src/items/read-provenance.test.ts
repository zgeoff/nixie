import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildLetters } from '../test-utils/build-letters.ts';
import { readProvenance } from './read-provenance.ts';

test.each([
  {
    title: 'the words the user wrote, whatever the turn read',
    byOwner: true,
    sources: ['letters.letter'],
    readsOutside: true,
    expected: 'owner',
  },
  {
    title: "words from the user's message alone",
    byOwner: false,
    sources: ['threads.message'],
    readsOutside: false,
    expected: 'owner',
  },
  {
    title: 'words from a turn that read something from outside',
    byOwner: false,
    sources: ['threads.message'],
    readsOutside: true,
    expected: 'untrusted',
  },
  {
    title: 'words with another source too',
    byOwner: false,
    sources: ['threads.message', 'letters.letter'],
    readsOutside: false,
    expected: 'untrusted',
  },
  {
    title: 'words with no source',
    byOwner: false,
    sources: [],
    readsOutside: false,
    expected: 'untrusted',
  },
] as const)('it judges $title', async (row) => {
  const letters = buildLetters();

  const host = await startTestHost({ features: [letters] });

  const provenance = await host.read(letters, (tx) =>
    readProvenance(
      { wired: tx.wired, action: { cause: [] } },
      {
        probeOwnMessage: () => Promise.resolve(true),
        probeOutsideText: () => Promise.resolve(row.readsOutside),
      },
      { byOwner: row.byOwner, threadID: null, model: null },
      row.sources.map((type) => ({ type, id: 'source-1' })),
    ),
  );

  expect(provenance).toBe(row.expected);
});
