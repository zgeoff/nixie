import type { CreateTasksOptions } from '../types.ts';

// The options of a nixie with no tools, one free model and no trigger.
export function buildMockTasksOptions(
  overrides: Partial<CreateTasksOptions> = {},
): CreateTasksOptions {
  return {
    threadID: 'conversation',
    listTools: () => [],
    toToolName: (operation) => operation,
    listTriggers: () => [],
    listModels: () => Promise.resolve([]),
    renderSystem: () => Promise.resolve(''),
    ownerName: 'your human',
    isOwner: () => false,
    findPrice: () => Promise.resolve(0),
    hasPrices: () => Promise.resolve(true),
    wakeLimit: 20,
    ...overrides,
  };
}
