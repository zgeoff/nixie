import { expect, test } from 'bun:test';
import { inputAddedFieldsSchema, modelInputAddedCodec } from './model-input-added-codec';

test.each([
  {
    kind: 'inbox',
    source: {
      kind: 'inbox',
      read: [40, 41],
      marks: {
        pinnedCore: [{ itemID: 'item-1', version: 2 }],
        retrieved: [],
        invalidatedThrough: 39,
        waitNoticesTold: [37],
      },
    },
  },
  { kind: 'tool', source: { kind: 'tool', callKey: '52:1', result: 58, endsTurn: true } },
  { kind: 'notice', source: { kind: 'notice' } },
  { kind: 'images', source: { kind: 'images', from: 44 } },
] as const)('it decodes the $kind payload a writer encodes', (row) => {
  const payload = modelInputAddedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    source: row.source,
  });

  expect(modelInputAddedCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    source: row.source,
  });
});

test('it refuses a call ID in a tool payload', () => {
  expect(() =>
    modelInputAddedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: { kind: 'tool', callKey: '52:0', result: 58, callID: 'toolu_01' },
    }),
  ).toThrow(/callID/u);
});

test('it refuses a call key that is not a sequence and a place', () => {
  expect(() =>
    modelInputAddedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: { kind: 'tool', callKey: 'toolu_01', result: 58 },
    }),
  ).toThrow(/callKey/u);
});

test('it refuses an images payload with no first record', () => {
  expect(() =>
    modelInputAddedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: { kind: 'images' },
    }),
  ).toThrow(/from/u);
});

test('it reads the markers of an images record', () => {
  const fields = {
    messages: [],
    markers: [{ record: 44, place: 1, text: '<dropped-image id="b1" n="1"/>' }],
  };

  expect(inputAddedFieldsSchema.parse(fields)).toStrictEqual(fields);
});

test('it refuses a marker with no place', () => {
  expect(() =>
    inputAddedFieldsSchema.parse({
      messages: [],
      markers: [{ record: 44, text: '<dropped-image id="b1" n="1"/>' }],
    }),
  ).toThrow(/place/u);
});

test('it refuses a marker with no record', () => {
  expect(() =>
    inputAddedFieldsSchema.parse({
      messages: [],
      markers: [{ place: 0, text: '<dropped-image id="b1" n="1"/>' }],
    }),
  ).toThrow(/record/u);
});
