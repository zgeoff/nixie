import { expect, test } from 'bun:test';
import { formatOwnerParts } from './format-owner-parts.ts';

test.each([
  {
    name: 'an agent item with one agent',
    isShown: false,
    agentID: 'first',
    isSystem: false,
    parts: [],
  },
  {
    name: 'a system item with one agent',
    isShown: false,
    agentID: 'first',
    isSystem: true,
    parts: ['System'],
  },
  {
    name: 'an agent item with more',
    isShown: true,
    agentID: 'first',
    isSystem: false,
    parts: ['Wren'],
  },
  {
    name: 'a system item with more',
    isShown: true,
    agentID: 'first',
    isSystem: true,
    parts: ['System', 'Wren'],
  },
  {
    name: 'an item of a forgotten agent',
    isShown: true,
    agentID: 'gone',
    isSystem: false,
    parts: ['A forgotten agent'],
  },
])('it says whose $name is', (row) => {
  const parts = formatOwnerParts(
    { agentID: row.agentID, isSystem: row.isSystem },
    { isShown: row.isShown, options: [{ agentID: 'first', label: 'Wren' }] },
  );

  expect(parts).toStrictEqual(row.parts);
});
