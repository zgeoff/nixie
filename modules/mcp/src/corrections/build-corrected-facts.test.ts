import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import type { ToolCorrection } from '../types.ts';
import { buildCorrectedFacts } from './build-corrected-facts.ts';

function setupTest() {
  const correction: ToolCorrection = {
    changesData: true,
    isUndoable: false,
    destinations: { to: 'address', team: 'team' },
    amount: 'total',
    content: null,
    repeatKey: null,
    check: null,
  };

  return { correction };
}

test('it names no recipient and an unknown price for a tool that nothing corrects', () => {
  expect(buildCorrectedFacts(null, { to: 'ada@example.com', total: 5 })).toStrictEqual({
    recipients: [],
    price: null,
  });
});

test.each<[string, JsonObject, { kind: string; id: string }[]]>([
  [
    'each argument that is there',
    { to: 'ada@example.com', team: 7, total: 0 },
    [
      { kind: 'address', id: 'ada@example.com' },
      { kind: 'team', id: '7' },
    ],
  ],
  [
    'each entry of a list',
    { to: ['ada@example.com', 'bob@example.com'], total: 0 },
    [
      { kind: 'address', id: 'ada@example.com' },
      { kind: 'address', id: 'bob@example.com' },
    ],
  ],
  ['nobody for an argument with no value', { to: null, total: 0 }, []],
])('it names as recipient %s', (_name, input, recipients) => {
  const ctx = setupTest();

  expect(buildCorrectedFacts(ctx.correction, input)).toStrictEqual({ recipients, price: 0 });
});

test.each<[string, JsonObject, number | null]>([
  ['the amount', { total: 12.5 }, 12.5],
  ['nothing for an amount of 0', { total: 0 }, 0],
  ['unknown when the amount is missing', {}, null],
  ['unknown for an amount in words', { total: '12.5' }, null],
  ['unknown for an amount below 0', { total: -1 }, null],
])('it takes as price %s', (_name, input, price) => {
  const ctx = setupTest();

  expect(buildCorrectedFacts(ctx.correction, input)).toStrictEqual({ recipients: [], price });
});

test('it takes the price as unknown when the correction names no amount', () => {
  const ctx = setupTest();
  const facts = buildCorrectedFacts({ ...ctx.correction, amount: null }, { total: 5 });

  expect(facts).toStrictEqual({ recipients: [], price: null });
});
