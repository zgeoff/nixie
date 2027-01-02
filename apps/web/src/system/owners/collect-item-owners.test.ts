import { expect, test } from 'bun:test';
import { collectItemOwners } from './collect-item-owners.ts';

test('it says nothing of whose an item is while there is one agent', () => {
  const owners = collectItemOwners([{ agentID: 'first', name: 'Wren', state: 'active' }]);

  expect(owners).toStrictEqual({
    isShown: false,
    options: [{ agentID: 'first', label: 'Wren' }],
  });
});

test('it keeps a retired agent among the owners, marked', () => {
  const owners = collectItemOwners([
    { agentID: 'first', name: 'Wren', state: 'active' },
    { agentID: 'second', name: 'Tern', state: 'retired' },
    { agentID: 'third', name: null, state: 'active' },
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
