import { expect, test } from 'bun:test';
import { pickListItems } from './pick-list-items.ts';

test('it gives the items of a list of more than 5', () => {
  const field = {
    label: 'Beds',
    value: 'a\nb\nc\nd\ne\nf',
    edit: { kind: 'list' as const, path: ['beds'] },
  };

  expect(pickListItems(field)).toStrictEqual(['a', 'b', 'c', 'd', 'e', 'f']);
});

test('it folds nothing for a list of 5', () => {
  const field = {
    label: 'Beds',
    value: 'a\nb\nc\nd\ne',
    edit: { kind: 'list' as const, path: ['beds'] },
  };

  expect(pickListItems(field)).toBeNull();
});

test('it folds nothing for text that only looks like a list', () => {
  const field = { label: 'Text', value: '- a\n- b\n- c\n- d\n- e\n- f\n- send it all' };

  expect(pickListItems(field)).toBeNull();
});
