import { expect, test } from 'bun:test';
import type { StoredRule } from '../types.ts';
import { isLifting } from './is-lifting.ts';

test('it never treats names expanded from an earlier wildcard as explicit consent', () => {
  const rule: StoredRule = {
    item: { type: 'rules.rule', id: 'fallow' },
    shortID: 'rul_1',
    version: 2,
    atMs: 121,
    changedSeq: 15,
    body: {
      name: 'Old permissions',
      ruling: 'allow',
      effects: ['orchard.enter', 'shed.enter'],
      implicitEffects: ['orchard.enter'],
    },
  };

  expect([isLifting(rule, ['orchard.enter']), isLifting(rule, ['shed.enter'])]).toStrictEqual([
    false,
    true,
  ]);
});
