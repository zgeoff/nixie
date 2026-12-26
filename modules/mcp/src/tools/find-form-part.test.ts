import { expect, test } from 'bun:test';
import { findFormPart } from './find-form-part.ts';

test.each([
  ['the whole form', '#', { $defs: { 'a/b': { type: 'string' } }, anyOf: [true, { minimum: 1 }] }],
  ['a part with a slash in its name', '#/$defs/a~1b', { type: 'string' }],
  ['a part with an encoded name', '#/%24defs/a~1b', { type: 'string' }],
  ['an entry of a list', '#/anyOf/1', { minimum: 1 }],
  ['a part that is missing', '#/$defs/c', undefined],
  ['a part named like one of every object', '#/$defs/constructor', undefined],
  ['a place outside the form', 'https://garden.example/bed', undefined],
])('it finds %s', (_name, ref, part) => {
  const form = { $defs: { 'a/b': { type: 'string' } }, anyOf: [true, { minimum: 1 }] };

  expect(findFormPart(form, ref)).toStrictEqual(part);
});

test('it goes over no other part, because a form can point into a wide one over and over', () => {
  const reads = { count: 0 };

  const parts = new Proxy(
    { bed: { type: 'string' }, row: {} },
    {
      ownKeys: (target) => {
        reads.count += 1;

        return Reflect.ownKeys(target);
      },
    },
  );

  findFormPart({ $defs: parts }, '#/$defs/bed');

  expect(reads.count).toBe(0);
});
