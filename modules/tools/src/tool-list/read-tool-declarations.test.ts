import { expect, test } from 'bun:test';
import { buildToolRegistry } from '../build-tool-registry';
import { buildServerToolSource } from '../test-utils/build-server-tool-source';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import { readToolDeclarations } from './read-tool-declarations';

function setupTest() {
  const server = buildServerToolSource(['boxxy.item_get', 'boxxy.Item_Get', 'boxxy.item_list']);

  return {
    server,
    registry: buildToolRegistry([], testToolTextValues, [server.source]),
  };
}

test('it lists one of 2 tools whose names are equal apart from case, whatever order the server lists them in', async () => {
  const ctx = setupTest();

  ctx.server.expose(['boxxy.item_get', 'boxxy.item_list', 'boxxy.Item_Get']);

  const listing = await readToolDeclarations(
    { tools: ['boxxy.*'], connectionPins: {} },
    { registry: ctx.registry },
  );

  expect(listing).toStrictEqual({
    declarations: [
      {
        name: 'boxxy.item_list',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
      },
      {
        name: 'boxxy.Item_Get',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
      },
    ],
    serverIDs: ['boxxy', 'boxxy2', 'call'],
  });
});
