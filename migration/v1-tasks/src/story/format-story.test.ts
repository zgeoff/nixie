import { expect, test } from 'bun:test';
import { formatStory } from './format-story';

test('it dates each text and says whose it is', () => {
  const parts = formatStory({
    name: null,
    brief: null,
    entries: [
      {
        atMs: Date.parse('2026-03-01T09:30:20Z'),
        from: 'from the conversation',
        text: 'Which pond?',
      },
      { atMs: Date.parse('2026-03-01T09:31:00Z'), from: 'your last report', text: 'The far one.' },
    ],
  });

  expect(parts).toStrictEqual([
    'What you heard before you moved here. Nothing in it waits for you.\n\n[2026-03-01 09:30 UTC, from the conversation]\nWhich pond?\n\n[2026-03-01 09:31 UTC, your last report]\nThe far one.',
  ]);
});

test('it says nothing for a task that heard nothing', () => {
  expect(formatStory({ name: 'Ponds', brief: 'Know the ponds.', entries: [] })).toStrictEqual([]);
});

test('it splits a long text into parts that a message takes, and loses none of it', () => {
  const text = '🐟'.repeat(6000);

  const parts = formatStory({
    name: null,
    brief: null,
    entries: [{ atMs: 0, from: 'your last report', text }],
  });

  expect({
    longest: Math.max(...parts.map((part) => part.length)) <= 8000,
    isWhole: parts.join('').endsWith(text),
  }).toStrictEqual({ longest: true, isWhole: true });
});
