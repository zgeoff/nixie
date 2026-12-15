import { expect, test } from 'bun:test';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import { collectToolActions } from './collect-tool-actions';
import { toolActions } from './tool-actions';

test('it rejects a queued tool when only another feature supplies its connector', () => {
  const tool = buildMockToolDefinition({ name: 'catalogue.add', execution: 'queued' });

  const connectors = new Map([
    [tool.name, { run: () => Promise.reject(new Error('never called')) }],
  ]);

  const contributions = [
    toolActions.computer.provide({ tools: [tool], connectors: new Map() }),
    toolActions.communications.provide({ tools: [], connectors }),
  ];

  expect(() => collectToolActions(contributions)).toThrow('catalogue.add needs a connector');
});

test('it rejects two connectors for the same tool across groups', () => {
  const tool = buildMockToolDefinition({ name: 'catalogue.add', execution: 'queued' });

  const connectors = new Map([
    [tool.name, { run: () => Promise.reject(new Error('never called')) }],
  ]);

  const contributions = [
    toolActions.computer.provide({ tools: [tool], connectors }),
    toolActions.communications.provide({ tools: [tool], connectors }),
  ];

  expect(() => collectToolActions(contributions)).toThrow('two connectors handle catalogue.add');
});
