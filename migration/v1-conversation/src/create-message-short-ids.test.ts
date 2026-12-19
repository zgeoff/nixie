import { expect, test } from 'bun:test';
import { createMessageShortIDs } from './create-message-short-ids.ts';

test('it draws message short IDs of the message prefix and four characters, none twice', () => {
  const newShortID = createMessageShortIDs();
  const drawn = Array.from({ length: 2000 }, () => newShortID());

  expect({
    shapes: drawn.filter((id) => !/^msg_[0-9a-z]{4}$/u.test(id)),
    unique: new Set(drawn).size,
  }).toStrictEqual({
    shapes: [],
    unique: 2000,
  });
});
