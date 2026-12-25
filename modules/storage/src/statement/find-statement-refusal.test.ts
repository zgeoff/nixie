import { expect, test } from 'bun:test';
import { findStatementRefusal } from './find-statement-refusal.ts';

test('it gives the same refusal each time it gets a statement the store refuses', () => {
  const text = 'commit /* harbour */';

  findStatementRefusal(text);

  expect(findStatementRefusal(text)).toBe(
    "transaction control goes through the store's transactions and savepoints",
  );
});

test('it lets a statement run each time it gets one the store allows', () => {
  const text = 'select "label" from "harbour_boats"';

  findStatementRefusal(text);

  expect(findStatementRefusal(text)).toBeNull();
});
