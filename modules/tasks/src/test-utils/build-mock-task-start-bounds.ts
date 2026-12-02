import type { TaskStartBounds } from '../types';

export function buildMockTaskStartBounds(
  overrides: Partial<TaskStartBounds> = {},
): TaskStartBounds {
  return {
    models: [],
    limits: { default: { turns: 25, dollars: 2 }, max: { turns: 100, dollars: 10 } },
    memoryTools: {
      read: ['memory.recall', 'proposal.list_pending', 'moment.read'],
      write: ['memory.remember', 'memory.edit', 'moment.keep', 'moment.edit'],
    },
    conversationTools: ['skill.read'],
    reportDefaults: { start: 'wake', definition: 'next_turn' },
    ...overrides,
  };
}
