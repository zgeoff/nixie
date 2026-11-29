import { expect, test } from 'bun:test';
import { collectTestTypedWords } from './collect-test-typed-words';

test.each<[string, string, number, string[]]>([
  ['a pasted text that continues the last word', 'example.org.au', 11, []],
  ['a pasted text that follows a space', 'see example.org .au', 16, ['see example.org ']],
  ['a message typed whole', 'example.org', 11, ['example.org']],
])('it collects the typed words of %s', (_name, text, typedEnd, expected) => {
  const collected = collectTestTypedWords({
    sequence: 1,
    text,
    spans: [
      { start: 0, end: typedEnd, source: 'typed' },
      { start: typedEnd, end: text.length, source: 'pasted' },
    ],
    sentAt: 1_794_550_000_000,
  });

  expect(collected).toStrictEqual(expected);
});
