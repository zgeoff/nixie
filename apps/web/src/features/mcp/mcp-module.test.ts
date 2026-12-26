import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { mcpModule } from './mcp-module.ts';

test('it lists the servers again when one joins while the page is open', () => {
  expect(collectWatchedOperations(mcpModule.watches ?? [], 'mcp.connected')).toStrictEqual([
    'mcp.list-servers',
  ]);
});
