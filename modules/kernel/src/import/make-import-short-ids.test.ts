import { expect, test } from 'bun:test';
import { makeImportShortIDs } from './make-import-short-ids.ts';

test('it draws a new short ID when the first one it draws is already in use', () => {
  const draws = [
    [0, 1, 2, 3],
    [0, 1, 2, 3],
    [4, 5, 6, 7],
  ];

  const newShortID = makeImportShortIDs('msg', {
    bytes: () => Uint8Array.from(draws.shift() ?? []),
  });

  expect([newShortID(), newShortID()]).toStrictEqual(['msg_0123', 'msg_4567']);
});
