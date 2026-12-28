import { expect, test } from 'bun:test';
import { readModelWords, readResultQuotes } from './read-model-words.ts';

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

test('it keeps expiry links in tool results and leaves the other reads in Activity', async () => {
  const expiring = [
    { type: 'kernel.action', id: 'earlier' },
    { type: 'threads.message', id: 'late' },
    { type: 'scripts.outcome', id: 'report' },
    { type: 'scripts.script', id: 'script' },
    { type: 'calls.call', id: 'call' },
    { type: 'agent.thread', id: 'thread' },
  ];

  const note = { type: 'notebook.note', id: 'note' };
  const file = { type: 'files.file', id: 'file' };
  const sources = [note, ...expiring, file];

  const quotes = await readResultQuotes(sources);

  expect({ quotes, sources }).toStrictEqual({
    quotes: expiring,
    sources: [note, ...expiring, file],
  });
});
