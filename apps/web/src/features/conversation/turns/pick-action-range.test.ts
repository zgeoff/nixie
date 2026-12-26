import { expect, test } from 'bun:test';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { pickActionRange } from './pick-action-range.ts';

function setupTest() {
  return { tools: [{ name: 'garden_dig', outcome: 'done', actionID: 'action-1' }] as const };
}

test('it spans the turns of an earlier window', () => {
  const ctx = setupTest();

  const turns = [
    buildMockTurn({ startedAtMs: 1000, endedAtMs: 2000, tools: ctx.tools }),
    buildMockTurn({ startedAtMs: 3000, endedAtMs: 4000 }),
  ];

  expect(pickActionRange(turns, { untilMs: 5000 })).toStrictEqual({ fromMs: 1000, toMs: 4001 });
});

test.each([
  ['the newest window', {}, 2000],
  ['a turn that runs', { untilMs: 5000 }, null],
])('it leaves the end open for %s', (_case, window, endedAtMs) => {
  const ctx = setupTest();
  const turns = [buildMockTurn({ startedAtMs: 1000, endedAtMs, tools: ctx.tools })];

  expect(pickActionRange(turns, window)).toStrictEqual({ fromMs: 1000 });
});

test('it asks for nothing when no tool began an action', () => {
  expect(pickActionRange([buildMockTurn()], {})).toBeNull();
});
