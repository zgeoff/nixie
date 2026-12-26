import { expect, test } from 'bun:test';
import { readRowsByTurn } from './read-rows-by-turn.ts';

test('it yields each value after a turn of the event loop that started before it was asked for', async () => {
  const seen: string[] = [];

  setImmediate(() => {
    seen.push('turn');
  });

  const rows = await Array.fromAsync(readRowsByTurn(['a', 'b']));

  seen.push(...rows);

  expect(seen).toStrictEqual(['turn', 'a', 'b']);
});
