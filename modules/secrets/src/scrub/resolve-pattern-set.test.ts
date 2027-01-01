import { expect, test } from 'bun:test';
import { resolvePatternSet } from './resolve-pattern-set.ts';
import type { ValueForm } from './types.ts';

test('it keeps encoded patterns together at 300,000 source characters and splits when one more would exceed it', () => {
  const encoded = {
    parts: [],
    maxLength: 0,
    isEncoded: true,
    mark: { text: 'removed' },
  };

  const forms: ValueForm[] = [
    { ...encoded, pattern: new RegExp('a'.repeat(150_000), 'gu') },
    { ...encoded, pattern: new RegExp('b'.repeat(150_000), 'gu') },
  ];

  const atLimit = resolvePatternSet(forms).groups.map((group) => group.forms.length);

  forms.push({ ...encoded, pattern: /c/gu });

  const aboveLimit = resolvePatternSet(forms).groups.map((group) => group.forms.length);

  expect({ atLimit, aboveLimit }).toStrictEqual({ atLimit: [2], aboveLimit: [2, 1] });
});
