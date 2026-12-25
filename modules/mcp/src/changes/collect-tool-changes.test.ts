import { expect, test } from 'bun:test';
import { buildListedTool } from '../test-utils/build-connected-server.ts';
import { collectToolChanges } from './collect-tool-changes.ts';

test('it names each tool that is new, that says something else now, and that is gone', () => {
  const before = [
    buildListedTool({ name: 'prune' }),
    buildListedTool({ name: 'water' }),
    buildListedTool({ name: 'graft' }),
  ];

  const after = [
    buildListedTool({ name: 'prune', isReadOnly: true }),
    buildListedTool({ name: 'graft' }),
    buildListedTool({ name: 'dig' }),
  ];

  expect(collectToolChanges({ tools: before }, { tools: after })).toStrictEqual({
    added: ['dig'],
    changed: ['prune'],
    gone: ['water'],
  });
});

test('it takes a form whose keys come in another order for the same', () => {
  const before = buildListedTool({ inputSchema: { type: 'object', title: 'Tree' } });
  const after = buildListedTool({ inputSchema: { title: 'Tree', type: 'object' } });

  expect(collectToolChanges({ tools: [before] }, { tools: [after] })).toStrictEqual({
    added: [],
    changed: [],
    gone: [],
  });
});
