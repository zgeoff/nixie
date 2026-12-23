import { expect, test } from 'bun:test';
import { hasTriggerField } from './has-trigger-field.ts';

test.each([
  {
    row: 'a trigger field in a list',
    schema: { properties: { waits: { type: 'array', items: { field: 'trigger' } } } },
    expected: true,
  },
  {
    row: 'a property named field',
    schema: { properties: { field: { type: 'string', enum: ['trigger'] } } },
    expected: false,
  },
])('it answers $expected for $row', (testCase) => {
  expect(hasTriggerField(testCase.schema)).toBe(testCase.expected);
});
