import { expect, test } from 'bun:test';
import { collectItemOwners } from './collect-item-owners.ts';

test('it says nothing of whose an item is while there is one agent', () => {
  const owners = collectItemOwners([
    { agentID: 'first', name: 'Wren', state: 'active', isOriginal: true },
  ]);

  expect(owners).toStrictEqual({
    isShown: false,
    options: [{ agentID: 'first', label: 'Wren' }],
  });
});

test('it keeps a retired agent among the owners, marked', () => {
  const owners = collectItemOwners([
    { agentID: 'first', name: 'Wren', state: 'active', isOriginal: true },
    { agentID: 'second', name: 'Tern', state: 'retired', isOriginal: false },
    { agentID: 'third', name: null, state: 'active', isOriginal: false },
  ]);

  expect(owners).toStrictEqual({
    isShown: true,
    options: [
      { agentID: 'first', label: 'Wren' },
      { agentID: 'second', label: 'Tern (Retired)' },
      { agentID: 'third', label: 'Unnamed agent' },
    ],
  });
});
