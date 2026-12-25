import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { buildListedTool } from '../test-utils/build-connected-server.ts';
import type { Listing } from '../types.ts';
import { buildOffer } from './build-offer.ts';
import { toolOverridesSchema } from './tool-overrides-schema.ts';

function setupTest() {
  const seedForm = {
    type: 'object',
    properties: {
      email: { type: 'string' },
      total: { type: 'number' },
      note: { type: 'string' },
      requestID: { type: 'string' },
      filter: { type: 'object', properties: { owner: { type: 'string' } } },
    },
    required: ['email', 'requestID'],
  };

  const listing: Listing = {
    tools: [
      buildListedTool({ name: 'order', inputSchema: seedForm, isReadOnly: true, isUndoable: true }),
      buildListedTool({ name: 'read-log', isReadOnly: true, isUndoable: true }),
      buildListedTool({ name: 'burn' }),
    ],
    leftOut: [{ name: 'dig up', reason: 'its name is odd' }],
    protocol: 'current',
  };

  return {
    seedForm,
    offer: (overrides: JsonObject, changed: Partial<Listing> = {}) =>
      buildOffer(
        { name: 'garden', listing: { ...listing, ...changed } },
        toolOverridesSchema.parse(overrides),
      ),
  };
}

test('it offers each tool as the server lists it when nothing corrects it', () => {
  const ctx = setupTest();
  const offer = ctx.offer({ 'meadow.burn': { changes_data: false } });

  expect(offer).toStrictEqual({
    tools: [
      {
        ...buildListedTool({ name: 'order', inputSchema: ctx.seedForm }),
        isReadOnly: true,
        isUndoable: true,
        listedInput: ctx.seedForm,
        correction: null,
      },
      {
        ...buildListedTool({ name: 'read-log', isReadOnly: true, isUndoable: true }),
        listedInput: { type: 'object' },
        correction: null,
      },
      {
        ...buildListedTool({ name: 'burn' }),
        listedInput: { type: 'object' },
        correction: null,
      },
    ],
    leftOut: [{ name: 'dig up', reason: 'its name is odd' }],
  });
});

test('it takes the word of a correction over every hint, and shows no repeat key', () => {
  const ctx = setupTest();
  const offer = ctx.offer({ 'garden.order': { changes_data: true, repeat_key: 'requestID' } });

  expect(offer.tools[0]).toMatchObject({
    name: 'order',
    isReadOnly: false,
    isUndoable: false,
    inputSchema: {
      properties: { email: { type: 'string' } },
      required: ['email'],
    },
    listedInput: ctx.seedForm,
  });

  expect(offer.tools[0]?.inputSchema).not.toHaveProperty('properties.requestID');
});

test('it leaves out a tool with odd hints, and offers it once a correction takes their place', () => {
  const ctx = setupTest();
  const tools = [buildListedTool({ name: 'count', hasOddHints: true })];
  const odd = ctx.offer({}, { tools, leftOut: [] });
  const corrected = ctx.offer({ 'garden.count': { changes_data: false } }, { tools, leftOut: [] });

  expect({ odd, corrected: corrected.tools.map((tool) => tool.name) }).toStrictEqual({
    odd: {
      tools: [],
      leftOut: [{ name: 'count', reason: 'what it says about itself is neither true nor false' }],
    },
    corrected: ['count'],
  });
});

test.each([
  ['recipient', { destinations: { to: 'address' } }, 'to'],
  ['amount', { amount: 'cost' }, 'cost'],
  ['content argument', { content: ['body'] }, 'body'],
  [
    'recipient inside another argument',
    { destinations: { 'filter.owner': 'address' } },
    'filter.owner',
  ],
  ['repeat key', { repeat_key: 'key' }, 'key'],
])(
  'it leaves out a tool whose correction names a %s that the form lacks',
  (_name, fields, name) => {
    const ctx = setupTest();
    const offer = ctx.offer({ 'garden.order': { changes_data: true, ...fields } });

    expect(offer.leftOut.at(-1)).toStrictEqual({
      name: 'order',
      reason: `your correction names ${name}, which its form lacks`,
    });
  },
);

test.each([
  ['the server lacks', 'garden.find-order'],
  ['changes something', 'garden.burn'],
  ['another server has', 'meadow.read-log'],
])('it leaves out a tool whose correction checks with one that %s', (_name, check) => {
  const ctx = setupTest();
  const offer = ctx.offer({ 'garden.order': { changes_data: true, check } });

  expect(offer.leftOut.at(-1)).toStrictEqual({
    name: 'order',
    reason: `your correction checks with ${check}, and the server lists no such tool that only reads`,
  });
});

test('it offers a tool whose correction checks with one that only reads', () => {
  const ctx = setupTest();
  const offer = ctx.offer({ 'garden.order': { changes_data: true, check: 'garden.read-log' } });

  expect(offer.tools.map((tool) => tool.name)).toStrictEqual(['order', 'read-log', 'burn']);
});

test('it takes an argument that a branch or a reference of the form names', () => {
  const ctx = setupTest();

  const inputSchema = {
    type: 'object',
    anyOf: [{ properties: { team: { type: 'string' } } }, { $ref: '#/$defs/one' }],
    $defs: { one: { properties: { email: { type: 'string' } } } },
  };

  const offer = ctx.offer(
    { 'garden.tell': { changes_data: true, destinations: { team: 'team', email: 'address' } } },
    { tools: [buildListedTool({ name: 'tell', inputSchema })], leftOut: [] },
  );

  expect(offer.tools.map((tool) => tool.name)).toStrictEqual(['tell']);
});

test('it leaves out a tool whose repeat key stands behind a reference, which nixie can not take out', () => {
  const ctx = setupTest();

  const inputSchema = {
    type: 'object',
    allOf: [{ $ref: '#/$defs/key' }],
    $defs: { key: { properties: { requestID: { type: 'string' } } } },
  };

  const offer = ctx.offer(
    { 'garden.tell': { changes_data: true, repeat_key: 'requestID' } },
    { tools: [buildListedTool({ name: 'tell', inputSchema })], leftOut: [] },
  );

  expect(offer.leftOut).toStrictEqual([
    {
      name: 'tell',
      reason: "your correction fills in requestID, which nixie can't take out of its form",
    },
  ]);
});

test('it says so when a correction is for a tool that the server does not list', () => {
  const ctx = setupTest();
  const offer = ctx.offer({ 'garden.plant': { changes_data: true } });

  expect(offer.leftOut.at(-1)).toStrictEqual({
    name: 'plant',
    reason: 'you correct it, and the server does not list it',
  });
});

test('it offers nothing of a server that is not listed yet', () => {
  expect(buildOffer({ name: 'garden', listing: null }, {})).toStrictEqual({
    tools: [],
    leftOut: [],
  });
});
