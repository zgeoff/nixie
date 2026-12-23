import type { RuledAction } from '../types.ts';

export function buildMockRuledAction(overrides: Partial<RuledAction> = {}): RuledAction {
  return {
    operation: 'notebook.write',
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
    ...overrides,
  };
}
