import { expect, test } from 'bun:test';
import { collectFittingMatches } from './collect-fitting-matches.ts';

function setupTest() {
  const first = { part: 1, text: 'a'.repeat(50) };
  const second = { part: 2, text: 'b'.repeat(50) };

  return { first, second };
}

test('it keeps the matches that fit, from the first on', () => {
  const ctx = setupTest();

  expect({
    both: collectFittingMatches([ctx.first, ctx.second], 200),
    one: collectFittingMatches([ctx.first, ctx.second], 100),
  }).toStrictEqual({ both: [ctx.first, ctx.second], one: [ctx.first] });
});

test('it shortens a first match that alone passes the budget', () => {
  const ctx = setupTest();

  expect(collectFittingMatches([ctx.first, ctx.second], 70)).toStrictEqual([
    { part: 1, text: `${'a'.repeat(25)}…` },
  ]);
});
