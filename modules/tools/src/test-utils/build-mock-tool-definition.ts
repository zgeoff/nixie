import { faker } from '@faker-js/faker';
import type { EffectDeclaration } from '@heynixie/policy/rules';
import { z } from 'zod';
import type { ToolDefinition } from '../types';

export type MockToolDefinitionOverrides = Partial<Omit<ToolDefinition, 'declaration'>> & {
  readonly declaration?: Partial<EffectDeclaration>;
};

// A tool that answers a query with a note, declared in Zod as every nixie tool is.
export function buildMockToolDefinition(
  overrides: MockToolDefinitionOverrides = {},
): ToolDefinition {
  return {
    name: faker.string.alpha({ length: 12, casing: 'lower' }),
    description: faker.lorem.sentence(),
    execution: 'direct',
    input: z.strictObject({ query: z.string() }),
    output: z.strictObject({ text: z.string() }),
    run: () => Promise.resolve({ status: 'ok', result: { text: 'a note' } }),
    ...overrides,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      ...overrides.declaration,
      results: { text: 'owner_data', ...overrides.declaration?.results },
    },
  };
}
