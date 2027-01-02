import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { readTurns } from './read-turns.ts';

function setupTest() {
  return { stub: buildStubNixie({}) };
}

test('it reads the turns of the window, oldest first', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({ turnID: 'turn-2', startedAtMs: 2000 }),
    buildMockTurn({ turnID: 'turn-1', startedAtMs: 1000 }),
  ]);

  const turns = await readTurns(ctx.stub.nixie, { sinceMs: 500, untilMs: 3000 }, 'conversation');

  expect({ turns: turns.map((turn) => turn.turnID), calls: ctx.stub.calls }).toStrictEqual({
    turns: ['turn-1', 'turn-2'],
    calls: [
      {
        operation: 'agent.turns',
        input: { threadID: 'conversation', sinceMs: 500, untilMs: 3000 },
      },
    ],
  });
});

test('it reads on before the oldest turn while a read comes back full', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'agent.turns',
    Array.from({ length: 200 }, (_, index) =>
      buildMockTurn({ turnID: `turn-${index}`, startedAtMs: 10_000 + index }),
    ),
  );

  const turns = await readTurns(ctx.stub.nixie, {}, 'conversation');

  // the stub answers the same turns again, which ends the read
  expect({ count: turns.length, inputs: ctx.stub.calls.map((call) => call.input) }).toStrictEqual({
    count: 200,
    inputs: [
      { threadID: 'conversation', sinceMs: 0 },
      { threadID: 'conversation', sinceMs: 0, untilMs: 10_000 },
    ],
  });
});
