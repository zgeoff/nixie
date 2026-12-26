import { expect, test } from 'bun:test';
import { toFunctionPath } from './to-function-path.ts';

test.each([
  ['beds.read', { area: 'beds', name: 'read' }],
  ['seed-trays.move-out', { area: 'seedTrays', name: 'moveOut' }],
  ['mcp-shed.open.door-2', { area: 'mcpShed', name: 'openDoor2' }],
  ['shed.Rake.All', { area: 'shed', name: 'RakeAll' }],
])('it finds %s in camel case', (operation, path) => {
  expect(toFunctionPath(operation)).toStrictEqual(path);
});
