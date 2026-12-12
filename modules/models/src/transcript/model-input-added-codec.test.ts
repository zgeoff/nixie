import { expect, test } from 'bun:test';
import type { z } from 'zod';
import {
  imagesFieldsSchema,
  modelInputAddedCodec,
  toolFieldsSchema,
} from './model-input-added-codec';

test.each([
  {
    source: 'inbox',
    fields: {
      read: [40, 41],
      marks: {
        pinnedCore: [{ itemID: 'item-1', version: 2 }],
        retrieved: [],
        invalidatedThrough: 39,
        waitNoticesTold: [37],
      },
    },
  },
  { source: 'tool', fields: { callKey: '52:1', result: 58, endsTurn: true } },
  { source: 'notice', fields: {} },
  { source: 'images', fields: { from: 44 } },
] as const)('it decodes the $source payload a writer encodes', (row) => {
  const payload = modelInputAddedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    source: row.source,
    ...row.fields,
  });

  expect(modelInputAddedCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    source: row.source,
    ...row.fields,
  });
});

test('it refuses a call ID in a tool payload', () => {
  expect(() =>
    modelInputAddedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: 'tool',
      callKey: '52:0',
      result: 58,
      callID: 'toolu_01',
    }),
  ).toThrow(/callID/u);
});

test('it refuses a call key that is not a sequence and a place', () => {
  expect(() =>
    modelInputAddedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: 'tool',
      callKey: 'toolu_01',
      result: 58,
    }),
  ).toThrow(/callKey/u);
});

test('it refuses an images payload with no first record', () => {
  expect(() =>
    modelInputAddedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: 'images',
    }),
  ).toThrow(/from/u);
});

test.each([
  { source: 'notice', field: 'from', fields: { from: 44 } },
  { source: 'tool', field: 'read', fields: { callKey: '52:0', result: 58, read: [40] } },
  {
    source: 'inbox',
    field: 'callKey',
    fields: {
      read: [40],
      marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 39 },
      callKey: '52:0',
    },
  },
])('it refuses a $source payload that holds $field', (row) => {
  expect(() =>
    modelInputAddedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: row.source,
      ...row.fields,
    }),
  ).toThrow(new RegExp(row.field, 'u'));
});

test('it reads the markers of an images record', () => {
  expect(
    imagesFieldsSchema.parse({
      messages: [],
      markers: [{ record: 44, place: 1, text: '<dropped-image id="b1" n="1"/>' }],
    }),
  ).toStrictEqual({
    messages: [],
    markers: [{ record: 44, place: 1, text: '<dropped-image id="b1" n="1"/>' }],
  });
});

test('it refuses an images record with no markers', () => {
  expect(() => imagesFieldsSchema.parse({ messages: [] })).toThrow(/markers/u);
});

test('it refuses an images record that holds a message', () => {
  expect(() =>
    imagesFieldsSchema.parse({
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Bed 3: kale.' }] }],
      markers: [],
    }),
  ).toThrow(/messages/u);
});

test.each([
  { field: 'place', marker: { record: 44, text: '<dropped-image id="b1" n="1"/>' } },
  { field: 'record', marker: { place: 0, text: '<dropped-image id="b1" n="1"/>' } },
])('it refuses a marker with no $field', (row) => {
  expect(() => imagesFieldsSchema.parse({ messages: [], markers: [row.marker] })).toThrow(
    new RegExp(row.field, 'u'),
  );
});

test.each([
  { case: 'no message', messages: [] },
  {
    case: 'a user message',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Bed 3: kale.' }] }],
  },
])('it refuses a tool record that holds $case in place of its result', (row) => {
  expect(() => toolFieldsSchema.parse({ messages: row.messages })).toThrow(/messages/u);
});

test('it reads the tools a result loads, in the order it loads them', () => {
  const fields: z.input<typeof toolFieldsSchema> = {
    messages: [
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [{ type: 'text', text: 'mcp__nixie__beds_water, mcp__nixie__beds_dig' }],
        loads: ['mcp__nixie__beds_water', 'mcp__nixie__beds_dig'],
      },
    ],
  };

  expect(toolFieldsSchema.parse(fields)).toStrictEqual(fields);
});
