import { expect, test } from 'bun:test';
import { pickNameRefusal } from './pick-name-refusal.ts';

test.each([['Slate'], ['SLATE'], ['  slate '], ['Ｓｌａｔｅ']])(
  'it refuses a name that reads like one in use: %p',
  (name) => {
    expect(pickNameRefusal({ name, taken: ['Slate'] })).toStrictEqual({ kind: 'name-taken' });
  },
);

test('it takes a name that no one has', () => {
  expect(pickNameRefusal({ name: 'Rowan', taken: ['Slate'] })).toBeNull();
});
