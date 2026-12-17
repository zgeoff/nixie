import { expect, test } from 'bun:test';
import { isMatchingNode } from './is-matching-node.ts';

test.each([
  ['a value of its type', { type: 'string' }, 'Basil', true],
  ['a value of another type', { type: 'integer' }, 'Basil', false],
  ['a whole number for a number', { type: 'number' }, 3, true],
  ['a fraction for an integer', { type: 'integer' }, 1.5, false],
  ['one of several types', { type: ['string', 'null'] }, null, true],
  ['its const', { const: 'text' }, 'text', true],
  ['another const', { const: 'text' }, 'time', false],
  ['an enum option', { enum: ['north', 'south'] }, 'south', true],
  ['a value outside the enum', { enum: ['north', 'south'] }, 'east', false],
  [
    'an object whose tag matches',
    { type: 'object', properties: { kind: { const: 'text' } }, required: ['kind'] },
    { kind: 'text', when: 'after lunch' },
    true,
  ],
  [
    'an object whose tag does not match',
    { type: 'object', properties: { kind: { const: 'time' } }, required: ['kind'] },
    { kind: 'text' },
    false,
  ],
  [
    'an object missing a required field',
    { type: 'object', properties: { kind: { const: 'time' } }, required: ['kind'] },
    {},
    false,
  ],
  [
    'an object with a field a closed object lacks',
    { type: 'object', properties: { kind: { type: 'string' } }, additionalProperties: false },
    { kind: 'text', when: 'after lunch' },
    false,
  ],
  [
    'an object with a field an open object lacks',
    { type: 'object', properties: { kind: { type: 'string' } } },
    { kind: 'text', when: 'after lunch' },
    true,
  ],
  ['time text the model wrote', { type: 'integer', meaning: 'time' }, '2027-01-01T09:00', true],
  ['a stored time', { type: 'integer', meaning: 'time' }, 1_798_761_600_000, true],
  ['a short ID', { type: 'string', meaning: 'id', subjectType: 'garden.plant' }, 'p1', true],
  ['a number for an ID', { type: 'string', meaning: 'id', subjectType: 'garden.plant' }, 3, false],
  [
    'a union with a matching branch',
    { anyOf: [{ type: 'integer' }, { type: 'null' }] },
    null,
    true,
  ],
  [
    'a union with no matching branch',
    { anyOf: [{ type: 'integer' }, { type: 'null' }] },
    'x',
    false,
  ],
  ['a schema of true', true, 'anything', true],
])('it answers %s', (_, node, value, isMatching) => {
  expect(isMatchingNode(node, value)).toBe(isMatching);
});
