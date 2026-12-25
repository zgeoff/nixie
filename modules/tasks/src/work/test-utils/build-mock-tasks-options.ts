import type { CreateTasksOptions } from '../types.ts';

// The options of a nixie with no tools, one free model, no trigger and no rules.
export function buildMockTasksOptions(
  overrides: Partial<CreateTasksOptions> = {},
): CreateTasksOptions {
  return {
    threadID: 'conversation',
    listTools: () => [],
    toToolName: (operation) => operation,
    listTriggers: () => [],
    settingTools: { memoryReads: [], memoryWrites: [], skillReads: [], starterReads: [] },
    listModels: () => Promise.resolve([]),
    renderSystem: () => Promise.resolve(''),
    time: { area: 'time', triggers: ['time.at'] },
    ownerName: 'your human',
    isOwner: () => false,
    findPrice: () => Promise.resolve(0),
    hasPrices: () => Promise.resolve(true),
    wakeLimit: 20,
    rules: null,
    ...overrides,
  };
}
