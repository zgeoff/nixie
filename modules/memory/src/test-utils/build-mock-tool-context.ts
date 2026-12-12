import { faker } from '@faker-js/faker';
import type { ToolContext, ToolRun } from '@heynixie/tools/definition';

export function buildMockToolContext(overrides: Partial<ToolRun> = {}): ToolContext {
  return {
    run: {
      runID: faker.string.uuid(),
      thread: 'conversation',
      tools: [],
      model: {
        model: `claude-${faker.lorem.word()}-${String(faker.number.int({ min: 1, max: 9 }))}`,
        profile: 'standard',
      },
      ...overrides,
    },
    callSequence: 1,
  };
}
