import { expect, test } from 'bun:test';
import { toStoredCredits } from './to-stored-credits.ts';

test('it keeps the ID and version of an item, and nothing else a policy put beside them', () => {
  const item = { type: 'gate.rule', id: 'dawn', words: 'let the milk in' };

  expect(toStoredCredits([{ item, version: 3 }])).toStrictEqual([
    { item: { type: 'gate.rule', id: 'dawn' }, version: 3 },
  ]);
});
