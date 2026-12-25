import { expect, test } from 'bun:test';
import { makeOfferPicker } from '../corrections/make-offer-picker.ts';
import { toolOverridesSchema } from '../corrections/tool-overrides-schema.ts';
import { buildConnectedServer, buildListedTool } from '../test-utils/build-connected-server.ts';
import { pickPlaceKinds } from './pick-place-kinds.ts';

function setupTest() {
  const tellForm = { type: 'object', properties: { to: {}, cc: {}, team: {} } };

  const server = buildConnectedServer({
    listing: {
      tools: [
        buildListedTool(),
        buildListedTool({ name: 'trees.fell' }),
        buildListedTool({ name: 'count', isReadOnly: true }),
        buildListedTool({ name: 'tell', isReadOnly: true, inputSchema: tellForm }),
      ],
      leftOut: [],
      protocol: 'current',
    },
  });

  return {
    findNamed: (name: string) => (name === server.name ? server : null),
    pickOffer: makeOfferPicker(
      toolOverridesSchema.parse({
        'orchard.tell': {
          changes_data: true,
          destinations: { to: 'address', cc: 'address', team: 'team' },
        },
      }),
    ),
  };
}

test.each([
  ['a tool that changes something', 'orchard.prune', ['server']],
  ['a tool whose own name has a dot', 'orchard.trees.fell', ['server']],
  ['a tool whose correction names recipients', 'orchard.tell', ['server', 'address', 'team']],
  ['a tool that only reads', 'orchard.count', null],
  ['a tool that the server does not list', 'orchard.burn', null],
  ['an operation of nixie', 'orchards.prune', null],
  ['a name with no tool', 'orchard', null],
])('it gives the kinds of place of %s', (_name, operation, kinds) => {
  const ctx = setupTest();

  expect(pickPlaceKinds(ctx, ctx.pickOffer, operation)).toStrictEqual(kinds);
});

test('it gives none for a tool of a server that is not listed yet', () => {
  const ctx = setupTest();
  const unlisted = { findNamed: () => buildConnectedServer() };

  expect(pickPlaceKinds(unlisted, ctx.pickOffer, 'orchard.prune')).toBeNull();
});
