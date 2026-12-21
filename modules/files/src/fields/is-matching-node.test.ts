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
  ['time text the model wrote', { type: 'integer', field: 'time' }, '2027-01-01T09:00', true],
  ['a stored time', { type: 'integer', field: 'time' }, 1_798_761_600_000, true],
  ['a short ID', { type: 'string', field: 'id', subjectType: 'garden.plant' }, 'p1', true],
  ['a number for an ID', { type: 'string', field: 'id', subjectType: 'garden.plant' }, 3, false],
  ['a short ID for a subject', { type: 'object', field: 'subject' }, 'n4', true],
  [
    'a stored subject',
    { type: 'object', field: 'subject' },
    { type: 'garden.plant', id: 'p1' },
    true,
  ],
  ['a number for a subject', { type: 'object', field: 'subject' }, 3, false],
  ['a file ID', { type: 'string', field: 'file' }, 'f2', true],
  ['a number for a file', { type: 'string', field: 'file' }, 3, false],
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
  [
    'a value that fits every part',
    { allOf: [{ type: 'string' }, { enum: ['north', 'south'] }] },
    'north',
    true,
  ],
  [
    'a value that misses one part',
    { allOf: [{ type: 'string' }, { enum: ['north', 'south'] }] },
    'east',
    false,
  ],
  ['a schema of true', true, 'anything', true],
  ['a schema of false', false, 'anything', false],
  [
    'a pair whose items match',
    { type: 'array', prefixItems: [{ const: 'words' }, { type: 'string' }], items: false },
    ['words', 'plain text'],
    true,
  ],
  [
    'a pair whose first item does not match',
    { type: 'array', prefixItems: [{ const: 'photo' }, { type: 'string' }], items: false },
    ['words', 'plain text'],
    false,
  ],
  [
    'a pair with an item past its end',
    { type: 'array', prefixItems: [{ const: 'photo' }, { type: 'string' }], items: false },
    ['photo', 'a', 'b'],
    false,
  ],
  [
    'a list with an item of another type',
    { type: 'array', items: { type: 'number' } },
    [1, 'a'],
    false,
  ],
  ['a list shorter than its least', { type: 'array', minItems: 2 }, [1], false],
  ['a list longer than its most', { type: 'array', maxItems: 1 }, [1, 2], false],
])('it answers %s', (_, node, value, isMatching) => {
  expect(isMatchingNode(node, value, { root: node, textMarks: ['time', 'id', 'subject'] })).toBe(
    isMatching,
  );
});

test.each([
  ['a field whose mark takes text', ['time'], true],
  ['a field whose mark takes no text', [], false],
])('it matches text in %s by that alone', (_, textMarks, isMatching) => {
  const node = { type: 'integer', field: 'time' };

  expect(isMatchingNode(node, '2027-01-01T09:00', { root: node, textMarks })).toBe(isMatching);
});

test.each([
  ['a value its named part takes', 'Basil', true],
  ['a value its named part refuses', 3, false],
])('it follows a reference to %s', (_, value, isMatching) => {
  const root = { $defs: { name: { type: 'string' } } };

  expect(isMatchingNode({ $ref: '#/$defs/name' }, value, { root, textMarks: [] })).toBe(isMatching);
});

test.each([
  ['a value the last part takes', 'Basil', true],
  ['a value the last part refuses', 3, false],
])('it follows a reference to a reference to %s', (_, value, isMatching) => {
  const root = { $defs: { name: { $ref: '#/$defs/text' }, text: { type: 'string' } } };

  expect(isMatchingNode({ $ref: '#/$defs/name' }, value, { root, textMarks: [] })).toBe(isMatching);
});

test('it matches nothing for references that name each other', () => {
  const root = { $defs: { left: { $ref: '#/$defs/right' }, right: { $ref: '#/$defs/left' } } };

  expect(isMatchingNode({ $ref: '#/$defs/left' }, 'Basil', { root, textMarks: [] })).toBe(false);
});

test.each([
  ['a value the root takes', { name: 'Basil', parent: { name: 'Mint' } }, true],
  ['a value the root refuses', { name: 'Basil', parent: { name: 3 } }, false],
])('it follows a reference to the root for %s', (_, value, isMatching) => {
  const root = { type: 'object', properties: { name: { type: 'string' }, parent: { $ref: '#' } } };

  expect(isMatchingNode(root, value, { root, textMarks: [] })).toBe(isMatching);
});
