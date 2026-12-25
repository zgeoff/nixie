import { expect, test } from 'bun:test';
import { collectFieldSlots } from '../translate/collect-field-slots.ts';
import { fillTriggerFields } from './fill-trigger-fields.ts';

test.each(['const', 'enum', 'default', 'examples'])(
  'it leaves a value under %s as it is, though it looks like a trigger field',
  (keyword) => {
    const schema = {
      type: 'object',
      properties: { mode: { [keyword]: [{ field: 'trigger' }] } },
    };

    const filled = fillTriggerFields(schema, [
      { on: 'bell.rang', description: 'The doorbell rings.', match: {} },
    ]);

    expect(filled).toStrictEqual({
      type: 'object',
      properties: { mode: { [keyword]: [{ field: 'trigger' }] } },
    });
  },
);

test.each(['const', 'enum', 'default', 'examples'])(
  'it fills a trigger field whose property is named %s',
  (name) => {
    const schema = { type: 'object', properties: { [name]: { field: 'trigger' } } };

    const filled = fillTriggerFields(schema, [
      { on: 'bell.rang', description: 'The doorbell rings.', match: {} },
    ]);

    expect(filled).toStrictEqual({
      type: 'object',
      properties: {
        [name]: {
          anyOf: [
            {
              type: 'object',
              description: 'The doorbell rings.',
              properties: { on: { const: 'bell.rang' }, match: {} },
              required: ['on', 'match'],
              additionalProperties: false,
            },
          ],
        },
      },
    });
  },
);

test("it keeps the tool's own named part when a match's part would take its name", () => {
  const schema = {
    type: 'object',
    properties: {
      label: { $ref: '#/$defs/trigger:tide.turned:at' },
      when: { field: 'trigger' },
    },
    $defs: { 'trigger:tide.turned:at': { type: 'number' } },
  };

  const filled = fillTriggerFields(schema, [
    {
      on: 'tide.turned',
      description: 'The tide turns.',
      match: {
        type: 'object',
        properties: { at: { $ref: '#/$defs/at' } },
        $defs: { at: { type: 'string', field: 'time' } },
      },
    },
  ]);

  expect(filled).toStrictEqual({
    type: 'object',
    properties: {
      label: { $ref: '#/$defs/trigger:tide.turned:at' },
      when: {
        anyOf: [
          {
            type: 'object',
            description: 'The tide turns.',
            properties: {
              on: { const: 'tide.turned' },
              match: {
                type: 'object',
                properties: { at: { $ref: '#/$defs/trigger-2:tide.turned:at' } },
              },
            },
            required: ['on', 'match'],
            additionalProperties: false,
          },
        ],
      },
    },
    $defs: {
      'trigger:tide.turned:at': { type: 'number' },
      'trigger-2:tide.turned:at': { type: 'string', field: 'time' },
    },
  });
});

test.each([
  { name: 'a trigger among those given', on: 'tide.turned', paths: [['setAtMs'], ['match', 'at']] },
  { name: 'a trigger that is not', on: 'bell.rang', paths: [['setAtMs']] },
])('it keeps the other fields of a listed trigger, for $name', (row) => {
  const schema = {
    type: 'object',
    field: 'trigger',
    properties: { on: { type: 'string' }, match: {}, setAtMs: { type: 'integer', field: 'time' } },
    required: ['on', 'match', 'setAtMs'],
    additionalProperties: false,
  };

  const filled = fillTriggerFields(schema, [
    {
      on: 'tide.turned',
      description: 'The tide turns.',
      match: { type: 'object', properties: { at: { type: 'integer', field: 'time' } } },
    },
  ]);

  const slots = collectFieldSlots(filled, { on: row.on, match: { at: 7 }, setAtMs: 5 }, 'time');

  expect(slots.map((slot) => slot.path)).toIncludeSameMembers(row.paths);

  // A form shows a choice at this level in place of the fields.
  expect(filled).not.toHaveProperty('anyOf');
});
