import { expect, test } from 'bun:test';
import { startTestBoard } from './start-test-board.ts';

test('it asks before a card is pinned, and pins it once approved', async () => {
  const board = await startTestBoard();
  const actionID = await board.pin('Sweep the porch');

  const waiting = board.outside.applied.length;

  await board.approve();

  const result = await board.readResult(actionID);
  const counted = await board.testHost.readKindPayloads('board.answer-counted');

  expect({
    waiting,
    result: result?.kind,
    heard: board.outside.heard.length,
    counted,
  }).toMatchObject({ waiting: 0, result: 'done', heard: 1, counted: [{}] });
});
