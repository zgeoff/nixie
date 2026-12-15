import { expect, test } from 'bun:test';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import { collectToolActions } from './collect-tool-actions';
import { toolActions } from './tool-actions';

function setupTest() {
  const tool = buildMockToolDefinition({ name: 'catalogue.add', execution: 'queued' });

  const connectors = new Map([
    [tool.name, { run: () => Promise.reject(new Error('never called')) }],
  ]);

  return { tool, connectors };
}

test('it rejects a queued tool when only another feature supplies its connector', () => {
  const ctx = setupTest();

  const contributions = [
    toolActions.computer.provide({ tools: [ctx.tool], connectors: new Map() }),
    toolActions.communications.provide({ tools: [], connectors: ctx.connectors }),
  ];

  expect(() => collectToolActions(contributions)).toThrow('catalogue.add needs a connector');
});

test('it rejects two connectors for the same tool across groups', () => {
  const ctx = setupTest();

  const contributions = [
    toolActions.computer.provide({ tools: [ctx.tool], connectors: ctx.connectors }),
    toolActions.communications.provide({ tools: [ctx.tool], connectors: ctx.connectors }),
  ];

  expect(() => collectToolActions(contributions)).toThrow('two connectors handle catalogue.add');
});
