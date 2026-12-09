import { expect, test } from 'bun:test';
import { z } from 'zod';
import { answerBlockSchema } from './answer-block';
import { jsonObjectSchema } from './json-object';

test.each([
  { depth: 'the top level', text: '{"__proto__":"kept text"}' },
  { depth: 'a nested object', text: '{"field":{"__proto__":"kept text"}}' },
  { depth: 'an object in an array', text: '{"list":[{"__proto__":"kept text"}]}' },
])('it refuses the key __proto__ at $depth', (row) => {
  expect(() => jsonObjectSchema.parse(JSON.parse(row.text))).toThrow(/__proto__/u);
});

test('it refuses a call whose input holds the key __proto__', () => {
  const input: unknown = JSON.parse('{"field":{"__proto__":"kept text"}}');

  expect(() =>
    answerBlockSchema.parse({ type: 'call', id: 'toolu_01', name: 'beds.read', input }),
  ).toThrow(/__proto__/u);
});

test('it refuses to encode a call whose input holds the key __proto__', () => {
  const field: Record<string, string> = {};

  Object.defineProperty(field, '__proto__', { value: 'kept text', enumerable: true });

  expect(
    z.safeEncode(answerBlockSchema, {
      type: 'call',
      id: 'toolu_01',
      name: 'beds.read',
      input: { field },
    }).error?.issues,
  ).toStrictEqual([expect.objectContaining({ message: expect.stringMatching(/__proto__/u) })]);
});

test('it encodes every key of a call input that holds no __proto__ key', () => {
  expect(
    z.encode(answerBlockSchema, {
      type: 'call',
      id: 'toolu_01',
      name: 'beds.read',
      input: { bed: '3', rows: [{ plant: 'kale' }] },
    }),
  ).toStrictEqual({
    type: 'call',
    id: 'toolu_01',
    name: 'beds.read',
    input: { bed: '3', rows: [{ plant: 'kale' }] },
  });
});

test('it keeps every key of an object that holds no __proto__ key', () => {
  expect(
    jsonObjectSchema.parse(JSON.parse('{"bed":"3","rows":[{"plant":"kale"}],"depth":null}')),
  ).toStrictEqual({ bed: '3', rows: [{ plant: 'kale' }], depth: null });
});
