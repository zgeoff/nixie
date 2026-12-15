import type { JsonToolDefinition } from '../types';
import type { MockJsonToolDefinitionOverrides } from './build-mock-json-tool-definition';
import { buildMockJsonToolDefinition } from './build-mock-json-tool-definition';

// A tool named jobs_start whose input names a kind, which picks the variant `risky` or `plain`. The
// risky variant names the query as content.
export function buildMockVariantToolDefinition(
  overrides: MockJsonToolDefinitionOverrides = {},
): JsonToolDefinition {
  return buildMockJsonToolDefinition({
    name: 'jobs_start',
    input: { properties: { kind: { type: 'string' } }, required: ['kind', 'query'] },
    declaration: { effects: ['schedule'] },
    variants: {
      pick: (input) =>
        typeof input === 'object' && input !== null && 'kind' in input && input.kind === 'risky'
          ? 'risky'
          : 'plain',
      declarations: {
        plain: {
          effects: ['schedule'],
          destinations: [],
          amount: null,
          content: [],
          results: { text: 'owner_data' },
        },
        risky: {
          effects: ['schedule'],
          destinations: [],
          amount: null,
          content: ['query'],
          results: { text: 'owner_data' },
        },
      },
    },
    ...overrides,
  });
}
