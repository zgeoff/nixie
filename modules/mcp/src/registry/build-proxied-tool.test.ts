import { expect, test } from 'bun:test';
import type { ProxyCalls } from '../call/types';
import { buildToolForm } from '../test-utils/build-tool-form';
import { buildProxiedTool } from './build-proxied-tool';

test('it keeps the braces in a proxied tool description and in its field descriptions as written', () => {
  const calls: ProxyCalls = {
    resultTextChars: 100_000,
    clear: () => Promise.resolve({ kind: 'cleared', pinnedHash: null }),
    send: () => Promise.resolve({ kind: 'failed', message: 'was never called' }),
  };

  const built = buildProxiedTool(
    'srv.item_get',
    buildToolForm({
      description: 'Read one item for {{ owner.name }} and {{ anything }}.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: 'the {{ owner.name }} item' } },
        required: ['id'],
      },
    }),
    calls,
    {
      tool: 'srv.item_get',
      declaration: { effects: ['read'], destinations: [], amount: null, content: [] },
      reconcile: null,
      from: 'annotations',
      pinnedHash: 'sha256:pin',
      definitionsHash: null,
    },
  );

  const definition = built.kind === 'built' ? built.tool.definition : null;

  expect(definition).toMatchObject({
    description: 'Read one item for {{ owner.name }} and {{ anything }}.',
    input: { properties: { id: { description: 'the {{ owner.name }} item' } } },
  });
});
