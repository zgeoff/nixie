import { expect, test } from 'bun:test';
import { findReferredSchema } from './find-referred-schema.ts';

function setupTest() {
  const root = {
    type: 'object',
    $defs: { bed: { type: 'string', description: 'A bed.' }, plot: { $ref: '#/$defs/bed' } },
  };

  return { root, place: { root, followed: new Set<string>() } };
}

test('it opens the part that a chain of references names, under the description nearest the field', () => {
  const ctx = setupTest();

  const opened = findReferredSchema(
    { $ref: '#/$defs/plot', description: 'The bed to dig.' },
    ctx.place,
  );

  expect(opened?.node).toStrictEqual({ type: 'string', description: 'The bed to dig.' });
});

test('it answers a node with no reference as it is', () => {
  const ctx = setupTest();

  expect(findReferredSchema({ type: 'number' }, ctx.place)?.node).toStrictEqual({
    type: 'number',
  });
});

test('it answers null for a reference already followed on the way', () => {
  const ctx = setupTest();
  const place = { root: ctx.root, followed: new Set(['#']) };

  expect(findReferredSchema({ $ref: '#' }, place)).toBeNull();
});
