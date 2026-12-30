import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildLetters } from '../test-utils/build-letters.ts';
import { readProvenance } from './read-provenance.ts';

test.each([
  {
    title: 'the words the user wrote, whatever began the turn',
    byOwner: true,
    sources: ['letters.letter'],
    ownTypes: [],
    isOwnTurn: false,
    expected: 'owner',
  },
  {
    title: "words from the user's messages, in a turn that those began",
    byOwner: false,
    sources: ['threads.message', 'threads.message'],
    ownTypes: ['threads.message'],
    isOwnTurn: true,
    expected: 'owner',
  },
  {
    title: "words from the user's message, in a turn that somebody else's message began too",
    byOwner: false,
    sources: ['threads.message'],
    ownTypes: ['threads.message'],
    isOwnTurn: false,
    expected: 'untrusted',
  },
  {
    title: "words from somebody else's message",
    byOwner: false,
    sources: ['threads.message'],
    ownTypes: [],
    isOwnTurn: true,
    expected: 'untrusted',
  },
  {
    title: 'words with another source too',
    byOwner: false,
    sources: ['threads.message', 'letters.letter'],
    ownTypes: ['threads.message'],
    isOwnTurn: true,
    expected: 'untrusted',
  },
  {
    title: 'words with no source',
    byOwner: false,
    sources: [],
    ownTypes: ['threads.message'],
    isOwnTurn: true,
    expected: 'untrusted',
  },
] as const)('it judges $title', async (row) => {
  const letters = buildLetters();

  const host = await startTestHost({ features: [letters] });

  const provenance = await host.read(letters, (tx) =>
    readProvenance(
      { wired: tx.wired, action: { cause: [], startedSeq: 1 } },
      {
        probeOwnMessage: (_wired, _action, source) =>
          Promise.resolve(row.ownTypes.some((type) => type === source.type)),
        probeOwnTurn: () => Promise.resolve(row.isOwnTurn),
      },
      { byOwner: row.byOwner },
      row.sources.map((type) => ({ type, id: 'source-1' })),
    ),
  );

  expect(provenance).toBe(row.expected);
});
