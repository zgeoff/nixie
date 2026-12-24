import { expect, test } from 'bun:test';
import { collectHealed } from './collect-healed.ts';

test.each([
  {
    name: 'takes both marks off once nixie reads everything again',
    facts: { hasSettings: true, hasCharges: true },
    healed: { isSetAgain: false, lostThrough: null },
  },
  {
    name: 'keeps the mark of what nixie still misses',
    facts: { hasSettings: true, hasCharges: false },
    healed: { isSetAgain: false },
  },
  {
    name: 'keeps both marks while nixie misses both',
    facts: { hasSettings: false, hasCharges: false },
    healed: {},
  },
])('it $name', (row) => {
  const marks = { isSetAgain: true, lostThrough: '2026-11-05' };

  expect(collectHealed({ ...row.facts, ...marks })).toStrictEqual(row.healed);
});

test('it takes nothing off when there is no mark', () => {
  const facts = { hasSettings: true, hasCharges: true, isSetAgain: false, lostThrough: null };

  expect(collectHealed(facts)).toStrictEqual({});
});
