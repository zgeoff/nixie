import { expect, test } from 'bun:test';
import { MEMORY_PHRASES } from './memory-phrases.ts';

test('it empties the phrases of an item whose version it cannot read', () => {
  const phrases = MEMORY_PHRASES.declarations.map((declaration) => [
    declaration.keywords?.({ body: { triggers: ['well'] } }, {}),
    declaration.vectors?.({ body: { triggers: ['well'] } }, {}),
  ]);

  expect(phrases).toStrictEqual([
    [[], []],
    [[], []],
  ]);
});
