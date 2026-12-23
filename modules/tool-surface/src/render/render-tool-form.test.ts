import { expect, test } from 'bun:test';
import { renderToolForm } from './render-tool-form.ts';

test('it lists each field in plain words with an example', () => {
  const text = renderToolForm({
    name: 'garden_plan',
    description: 'Plans a bed.',
    input: {
      type: 'object',
      properties: {
        bedID: { type: 'string', field: 'id', description: 'The bed to plan.' },
        title: { type: 'string', minLength: 1, maxLength: 80 },
        startsAt: {
          anyOf: [{ type: 'integer' }, { type: 'null' }],
          field: 'time',
          description: 'When to start.',
        },
        soil: { type: 'string', enum: ['clay', 'sand'] },
        rows: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: { plants: { type: 'integer', minimum: 1 } },
            required: ['plants'],
          },
        },
      },
      required: ['bedID', 'title', 'startsAt'],
    },
  });

  expect(text).toBe(
    [
      'garden_plan: Plans a bed.',
      'Its input:',
      '- bedID: an ID. The bed to plan.',
      '- title: text of 1 to 80 characters',
      "- startsAt: a date and time, such as 2027-01-01T09:00, read in the user's zone, or null. When to start.",
      '- soil (may be left out): one of "clay", "sand"',
      '- rows (may be left out): a list of up to 6 items, each an object',
      '  - plants: a whole number, 1 or more',
      'Example input: {"bedID":"<ID>","title":"text","startsAt":"2027-01-01T09:00"}',
    ].join('\n'),
  );
});

test('it gives each shape of a field that takes more than one', () => {
  const text = renderToolForm({
    name: 'garden_wait',
    description: 'Waits.',
    input: {
      type: 'object',
      properties: {
        until: {
          oneOf: [
            {
              type: 'object',
              description: 'Rain.',
              properties: { on: { const: 'rain' } },
              required: ['on'],
            },
            {
              type: 'object',
              description: 'A frost.',
              properties: { on: { const: 'frost' }, degrees: { type: 'number' } },
              required: ['on', 'degrees'],
            },
          ],
        },
      },
      required: ['until'],
    },
  });

  expect(text).toBe(
    [
      'garden_wait: Waits.',
      'Its input:',
      '- until: an object',
      '  - an object. Rain.',
      '    - on: "rain"',
      '  - an object. A frost.',
      '    - on: "frost"',
      '    - degrees: a number',
      'Example input: {"until":{"on":"rain"}}',
    ].join('\n'),
  );
});

test('it says that a tool with no fields takes an empty input', () => {
  const text = renderToolForm({
    name: 'garden_dig',
    description: 'Digs.',
    input: { type: 'object', properties: {} },
  });

  expect(text).toBe('garden_dig: Digs.\nIts input is empty.\nExample input: {}');
});

test('it ends at a field that holds the shape around it', () => {
  const text = renderToolForm({
    name: 'garden_nest',
    description: 'Nests beds.',
    input: {
      type: 'object',
      properties: { bed: { $ref: '#/$defs/bed' } },
      required: ['bed'],
      $defs: {
        bed: { type: 'object', properties: { inside: { $ref: '#/$defs/bed' } } },
      },
    },
  });

  expect(text).toBe(
    [
      'garden_nest: Nests beds.',
      'Its input:',
      '- bed: an object',
      '  - inside (may be left out): the same shape again',
      'Example input: {"bed":{}}',
    ].join('\n'),
  );
});
