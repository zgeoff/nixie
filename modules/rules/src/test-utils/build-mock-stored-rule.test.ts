import { expect, test } from 'bun:test';
import { buildMockStoredRule } from './build-mock-stored-rule.ts';

test('it builds a rule in force keyed by its name, with overrides on top', () => {
  expect(buildMockStoredRule({ name: 'notes', ruling: 'ask' }, { version: 2 })).toStrictEqual({
    item: { type: 'rules.rule', id: 'notes' },
    shortID: 'u-notes',
    version: 2,
    atMs: 0,
    changedSeq: 0,
    writerID: 'owner',
    body: { name: 'notes', ruling: 'ask' },
  });
});
