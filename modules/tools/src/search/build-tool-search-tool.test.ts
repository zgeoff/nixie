import { expect, test } from 'bun:test';
import { buildToolRegistry } from '../build-tool-registry';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import { buildToolSearchTool } from './build-tool-search-tool';

function setupTest() {
  return { registry: buildToolRegistry([buildToolSearchTool()], testToolTextValues) };
}

test.each([
  { row: 'no count', input: { query: 'garden notes' } },
  { row: 'a count of 1', input: { query: 'garden notes', limit: 1 } },
  { row: 'a count of 40', input: { query: 'garden notes', limit: 40 } },
])('it takes a search with $row', (testCase) => {
  const ctx = setupTest();

  expect(ctx.registry.findTool('tool.search')?.parseInput(testCase.input)).toStrictEqual({
    isValid: true,
  });
});
