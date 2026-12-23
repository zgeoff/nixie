import { expect, test } from 'bun:test';
import { formatShellWord } from './format-shell-word.ts';

test.each([
  { word: '/data/nixie.db.schema-41', expected: '/data/nixie.db.schema-41' },
  { word: '/garden shed/nixie.db', expected: "'/garden shed/nixie.db'" },
  { word: "/gardener's/nixie.db", expected: String.raw`'/gardener'\''s/nixie.db'` },

  // zsh reads a leading = as the path of a command.
  { word: '=shed/nixie.db', expected: "'=shed/nixie.db'" },
  { word: '', expected: "''" },
])('it writes $word as $expected', (row) => {
  expect(formatShellWord(row.word)).toBe(row.expected);
});
