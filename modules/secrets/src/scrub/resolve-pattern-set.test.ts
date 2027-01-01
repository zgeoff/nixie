import { expect, test } from 'bun:test';
import { resolvePatternSet } from './resolve-pattern-set.ts';
import type { ValueForm } from './types.ts';

test.each([
  { length: 300_000, groups: [2] },
  { length: 300_001, groups: [1, 1] },
])('it groups encoded patterns with $length source characters', (row) => {
  const encoded = {
    parts: [],
    maxLength: 0,
    isEncoded: true,
    mark: { text: 'removed' },
  };

  const forms: ValueForm[] = [
    { ...encoded, pattern: new RegExp('a'.repeat(150_000), 'gu') },
    { ...encoded, pattern: new RegExp('b'.repeat(row.length - 150_000), 'gu') },
  ];

  const patterns = resolvePatternSet(forms);

  expect(patterns.groups.map((group) => group.forms.length)).toStrictEqual([...row.groups]);
});
