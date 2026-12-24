import { expect, test } from 'bun:test';
import { pickListItems } from './pick-list-items.ts';

test('it gives the items of a line that lists more than 5', () => {
  expect(pickListItems({ label: 'Beds', value: '- a\n- b\n- c\n- d\n- e\n- f' })).toStrictEqual([
    '- a',
    '- b',
    '- c',
    '- d',
    '- e',
    '- f',
  ]);
});

test('it gives the items of a list that you can edit, whatever its lines start with', () => {
  const field = {
    label: 'Beds',
    value: 'a\nb\nc\nd\ne\nf',
    edit: { kind: 'list' as const, path: ['beds'] },
  };

  expect(pickListItems(field)).toHaveLength(6);
});

test.each([
  ['a list of 5', '- a\n- b\n- c\n- d\n- e'],
  ['a letter of many lines', 'Dear Sam,\n\nPeas\nBeans\nLeeks\nKale\nBest,\nInes'],
])('it folds nothing for %s', (_name, value) => {
  expect(pickListItems({ label: 'Text', value })).toBeNull();
});
