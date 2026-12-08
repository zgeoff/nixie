import { expect, test } from 'bun:test';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import { buildMockToolDefinition } from '../test-utils/build-mock-tool-definition';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import { isToolDeferred } from './is-tool-deferred';

test('it keeps a tool loaded whose definition says the session loads it', () => {
  const registry = buildToolRegistry(
    [buildMockToolDefinition({ name: 'garden.water', loaded: true })],
    testToolTextValues,
  );

  expect(isToolDeferred('garden.water', registry)).toBe(false);
});

test('it defers a tool whose definition leaves out that the session loads it', () => {
  const registry = buildToolRegistry(
    [buildMockToolDefinition({ name: 'memory.recall' })],
    testToolTextValues,
  );

  expect(isToolDeferred('memory.recall', registry)).toBe(true);
});

test('it defers a name that no registered tool has', () => {
  const registry = buildToolRegistry([], testToolTextValues);

  expect(isToolDeferred('garden.water', registry)).toBe(true);
});

test('it defers a server tool whose definition says the session loads it', () => {
  const served = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'call.hang_up', loaded: true })],
    testToolTextValues,
  );

  const registry = buildToolRegistry([], testToolTextValues, [
    { toolNames: () => ['call.hang_up'], findTool: served.findTool },
  ]);

  expect(isToolDeferred('call.hang_up', registry)).toBe(true);
});
