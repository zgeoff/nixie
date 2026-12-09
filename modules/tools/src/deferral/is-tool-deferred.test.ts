import { expect, test } from 'bun:test';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import { buildMockToolDefinition } from '../test-utils/build-mock-tool-definition';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import type { JsonToolDefinition, ToolDefinition, ToolSource } from '../types';
import { isToolDeferred } from './is-tool-deferred';

function setupTest() {
  return {
    buildRegistry: (
      definitions: readonly (ToolDefinition | JsonToolDefinition)[],
      sources: readonly ToolSource[] = [],
    ) => buildToolRegistry(definitions, testToolTextValues, sources),
  };
}

test('it keeps a tool loaded whose definition says the session loads it', () => {
  const ctx = setupTest();

  const registry = ctx.buildRegistry([
    buildMockToolDefinition({ name: 'garden.water', loaded: true }),
  ]);

  expect(isToolDeferred('garden.water', registry)).toBe(false);
});

test('it defers a tool whose definition leaves out that the session loads it', () => {
  const ctx = setupTest();
  const registry = ctx.buildRegistry([buildMockToolDefinition({ name: 'memory.recall' })]);

  expect(isToolDeferred('memory.recall', registry)).toBe(true);
});

test('it defers a tool whose definition says the session does not load it', () => {
  const ctx = setupTest();

  const registry = ctx.buildRegistry([
    buildMockToolDefinition({ name: 'garden.water', loaded: false }),
  ]);

  expect(isToolDeferred('garden.water', registry)).toBe(true);
});

test('it defers a name that no registered tool has', () => {
  const ctx = setupTest();
  const registry = ctx.buildRegistry([]);

  expect(isToolDeferred('garden.water', registry)).toBe(true);
});

test('it defers a server tool whose definition says the session loads it', () => {
  const ctx = setupTest();

  const served = ctx.buildRegistry([
    buildMockJsonToolDefinition({ name: 'call.hang_up', loaded: true }),
  ]);

  const registry = ctx.buildRegistry(
    [],
    [{ toolNames: () => ['call.hang_up'], findTool: served.findTool }],
  );

  expect(isToolDeferred('call.hang_up', registry)).toBe(true);
});
