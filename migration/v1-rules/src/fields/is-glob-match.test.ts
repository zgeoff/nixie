import { expect, test } from 'bun:test';
import { isGlobMatch } from './is-glob-match.ts';

test.each([
  { pattern: 'notebook.f*', name: 'notebook.forget', expected: true },
  { pattern: '*.forget', name: 'notebook.forget', expected: true },
  { pattern: 'note*for*', name: 'notebook.forget', expected: true },
  { pattern: 'notebook.forget', name: 'notebook.forget', expected: true },
  { pattern: 'notebook.f*', name: 'notebook.read', expected: false },
  { pattern: 'notebook.f*d', name: 'notebook.forget', expected: false },
  { pattern: 'note*mail*', name: 'notebook.forget', expected: false },
  { pattern: 'notebook.for', name: 'notebook.forget', expected: false },
  { pattern: 'aba*ba', name: 'aba', expected: false },
])('it answers $expected for the pattern $pattern on $name', (row) => {
  expect(isGlobMatch(row.pattern, row.name)).toBe(row.expected);
});
