import { expect, test } from 'bun:test';
import type { InputRead } from './collect-list-ticks.ts';
import { collectListTicks } from './collect-list-ticks.ts';
import type { QuestionField } from './types.ts';

test('it matches each line of a list with its item, and leaves any other line out', () => {
  const ticks = collectListTicks(
    [
      { label: 'Beds', value: 'Water beans\nWater peas', edit: { path: ['beds'], kind: 'list' } },
      { label: 'Note', value: 'Early', edit: { path: ['note'], kind: 'text' } },
      { label: 'When', value: 'Tomorrow' },
    ],
    { kind: 'read', input: { beds: ['beans', 'peas'], note: 'Early' } },
    new Map(),
  );

  expect([...ticks]).toStrictEqual([
    [
      '["beds"]',
      {
        path: ['beds'],
        lines: ['Water beans', 'Water peas'],
        items: ['beans', 'peas'],
        off: new Set(),
      },
    ],
  ]);
});

test.each<[string, InputRead]>([
  ['the input is not to be had', { kind: 'none' }],
  ['the input holds one item more', { kind: 'read', input: { beds: ['beans', 'peas', 'leeks'] } }],
  ['the input holds no list there', { kind: 'read', input: { beds: 'beans' } }],
  ['the input holds nothing there', { kind: 'read', input: {} }],
])('it gives no ticks when %s', (_name, read) => {
  const field: QuestionField = {
    label: 'Beds',
    value: 'Water beans\nWater peas',
    edit: { path: ['beds'], kind: 'list' },
  };

  expect(collectListTicks([field], read, new Map()).size).toBe(0);
});

test.each<[string, InputRead, number[]]>([
  ['the same list', { kind: 'read', input: { beds: ['beans', 'peas'] } }, [1]],
  ['a list on its way', { kind: 'loading' }, [1]],
  ['a list that can not be read again', { kind: 'none' }, [1]],
  ['a list that changed', { kind: 'read', input: { beds: ['beans', 'leeks'] } }, []],
])('it gives %s the ticks you took off before: %j', (_name, read, expected) => {
  const ticks = collectListTicks(
    [
      {
        label: 'Beds',
        value: 'Water the first\nWater the second',
        edit: { path: ['beds'], kind: 'list' },
      },
    ],
    read,
    new Map([['["beds"]', { items: ['beans', 'peas'], off: new Set([1]) }]]),
  );

  expect([...(ticks.get('["beds"]')?.off ?? [])]).toStrictEqual(expected);
});

test('it keeps two lists of one card apart when they share a label', () => {
  const ticks = collectListTicks(
    [
      { label: 'Beds', value: 'Beans\nPeas', edit: { path: ['north'], kind: 'list' } },
      { label: 'Beds', value: 'Leeks\nKale', edit: { path: ['south'], kind: 'list' } },
    ],
    { kind: 'read', input: { north: ['beans', 'peas'], south: ['leeks', 'kale'] } },
    new Map([['["north"]', { items: ['beans', 'peas'], off: new Set([1]) }]]),
  );

  expect([...ticks.values()]).toStrictEqual([
    {
      path: ['north'],
      lines: ['Beans', 'Peas'],
      items: ['beans', 'peas'],
      off: new Set([1]),
    },
    { path: ['south'], lines: ['Leeks', 'Kale'], items: ['leeks', 'kale'], off: new Set() },
  ]);
});
