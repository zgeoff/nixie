import { expect, test } from 'bun:test';
import { runWithoutPosting } from './test-utils/run-without-posting.ts';

test('it buys and posts nothing after the posting line is deleted from the entry point', () => {
  const output = runWithoutPosting(0, 12);

  expect(output).toBe('0 {"kind":"done","book":0,"submitted":1,"usedUnits":12,"stop":true}');
});

test('it holds an 11-unit purchase with 90 of 100 units used after the posting line is deleted', () => {
  const output = runWithoutPosting(90, 11);

  expect(output).toBe('0 {"kind":"held","book":null,"submitted":0,"usedUnits":90,"stop":true}');
});
