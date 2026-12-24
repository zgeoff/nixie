import { expect, test } from 'bun:test';
import { readModelWords } from './read-model-words.ts';

test('it gives a model the recorded words for its tools, and for each result and message', async () => {
  const recorded = await Bun.file(new URL('fixtures/model-words.txt', import.meta.url)).text();
  const words = await readModelWords();

  expect(words).toBe(recorded);
});

test('it calls the user by their configured name in every result and message', async () => {
  const words = await readModelWords();

  // The titles are the recording's own.
  const lines = words.split('\n').filter((line) => !line.startsWith('## '));

  expect(lines.filter((line) => /\bthe (?:owner|user)\b/iu.test(line))).toStrictEqual([]);
});
