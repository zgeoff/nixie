import { expect, test } from 'bun:test';
import type { ConsentMessage } from '../types';
import { readEvidenceMessages } from './read-evidence-messages';

function setupTest() {
  const hourMs = 3_600_000;
  const at = 1_794_550_000_000;

  const messages: readonly ConsentMessage[] = [
    { sequence: 1, text: 'one', spans: [], sentAt: at - 30 * hourMs },
    { sequence: 2, text: 'two', spans: [], sentAt: at - 2 * hourMs },
    { sequence: 3, text: 'three', spans: [], sentAt: at - 40 * hourMs },
    { sequence: 4, text: 'four', spans: [], sentAt: at - hourMs },
  ];

  return {
    readSequences: async (turnMessageSequence: number | null, onBehalfOf: readonly number[]) => {
      const read = await readEvidenceMessages(
        (sequences) =>
          Promise.resolve(messages.filter((message) => sequences.includes(message.sequence))),
        { turnMessageSequence, onBehalfOf, at },
        { linkMaxAgeMs: 24 * hourMs },
      );

      return read.map((message) => message.sequence);
    },
  };
}

test('it keeps the turn message at any age and a linked message within the age limit', async () => {
  const ctx = setupTest();

  const sequences = await ctx.readSequences(3, [1, 2]);

  expect(sequences).toStrictEqual([2, 3]);
});

test('it reads nothing for a call with no turn message and no link', async () => {
  const ctx = setupTest();

  const sequences = await ctx.readSequences(null, []);

  expect(sequences).toStrictEqual([]);
});

test('it never reads a message that the call neither carries nor links', async () => {
  const ctx = setupTest();

  const sequences = await ctx.readSequences(4, []);

  expect(sequences).toStrictEqual([4]);
});
