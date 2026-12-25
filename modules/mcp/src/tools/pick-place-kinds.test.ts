import { expect, test } from 'bun:test';
import { buildConnectedServer, buildListedTool } from '../test-utils/build-connected-server.ts';
import { pickPlaceKinds } from './pick-place-kinds.ts';

test.each([
  ['a tool that changes something', 'orchard.prune', ['server']],
  ['a tool whose own name has a dot', 'orchard.trees.fell', ['server']],
  ['a tool that only reads', 'orchard.count', null],
  ['a tool that the server does not list', 'orchard.burn', null],
  ['an operation of nixie', 'orchards.prune', null],
  ['a name with no tool', 'orchard', null],
])('it gives the kinds of place of %s', (_name, operation, kinds) => {
  const server = buildConnectedServer({
    listing: {
      tools: [
        buildListedTool(),
        buildListedTool({ name: 'trees.fell' }),
        buildListedTool({ name: 'count', isReadOnly: true }),
      ],
      leftOut: [],
      protocol: 'current',
    },
  });

  const findNamed = (name: string) => (name === server.name ? server : null);

  expect(pickPlaceKinds({ findNamed }, operation)).toStrictEqual(kinds);
});

test('it gives none for a tool of a server that is not listed yet', () => {
  expect(pickPlaceKinds({ findNamed: () => buildConnectedServer() }, 'orchard.prune')).toBeNull();
});
