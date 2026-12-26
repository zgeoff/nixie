import { expect, test } from 'bun:test';
import { buildConnectedServer, buildListedTool } from '../test-utils/build-connected-server.ts';
import { collectUnchanged } from './collect-unchanged.ts';

test('it gives each tool that stayed the same, with the listing that held it first', () => {
  const server = buildConnectedServer({
    listing: {
      tools: [
        buildListedTool({ name: 'prune' }),
        buildListedTool({ name: 'water' }),
        buildListedTool({ name: 'graft' }),
      ],
      leftOut: [],
      protocol: 'current',
    },
    toolSeqs: new Map([
      ['prune', 7],
      ['water', 9],
      ['graft', 9],
    ]),
  });

  const tools = [
    buildListedTool({ name: 'prune' }),
    buildListedTool({ name: 'water', isReadOnly: true }),
    buildListedTool({ name: 'dig' }),
  ];

  expect(collectUnchanged(server, { tools })).toStrictEqual([{ name: 'prune', seq: 7 }]);
});

test('it gives none of the first listing', () => {
  const tools = [buildListedTool({ name: 'prune' })];

  expect(collectUnchanged(buildConnectedServer(), { tools })).toStrictEqual([]);
});
