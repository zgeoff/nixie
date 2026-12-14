import { expect, test } from 'bun:test';
import { validateWidgetEvent } from './validate-widget-event';

test('it validates nested fields and rejects unknown events only when a schema is declared', () => {
  const events = {
    open: {
      type: 'object',
      properties: { places: { type: 'array', items: { type: 'string' } } },
      required: ['places'],
      additionalProperties: false,
    },
  };

  expect(validateWidgetEvent(events, 'open', { places: ['port'] })).toStrictEqual([]);

  expect(validateWidgetEvent(events, 'open', { places: [4] })).toStrictEqual([
    'open.places[0] must be a string.',
  ]);

  expect(validateWidgetEvent(events, 'open', {})).toStrictEqual(['open.places is required.']);

  expect(validateWidgetEvent(events, 'open', { places: [], secret: false })).toStrictEqual([
    'open.secret is not declared.',
  ]);

  expect(validateWidgetEvent(events, 'close', {})).toStrictEqual(['Event close is not declared.']);
  expect(validateWidgetEvent(undefined, 'close', {})).toStrictEqual([]);
});
