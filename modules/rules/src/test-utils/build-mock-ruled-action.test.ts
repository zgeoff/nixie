import { expect, test } from 'bun:test';
import { buildMockRuledAction } from './build-mock-ruled-action.ts';

test('it builds a note write by the assistant, with overrides on top', () => {
  expect(buildMockRuledAction({ operation: 'notebook.read' })).toStrictEqual({
    operation: 'notebook.read',
    actorID: 'assistant',
    effects: ['notebook.write'],
    cause: [{ type: 'agent.thread', id: 'main' }],
    impact: {
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
      contacts: [],
    },
    input: { title: 'groceries' },
    contentArgs: new Set(),
    atMs: Date.UTC(2031, 2, 3),
    zone: 'UTC',
  });
});
