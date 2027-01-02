import { expect, test } from 'bun:test';
import { pickAllowed } from './pick-allowed.ts';

test('#pickAllowed gives the triggers of the column apart from its operations', () => {
  const allowed = pickAllowed(
    { kind: 'desk', followed: null },
    (kind) => (kind === 'desk' ? ['yard.dig', 'post.arrived', 'yard.plant', 'clock.ticked'] : []),
    (name) => name === 'post.arrived' || name === 'clock.ticked',
  );

  expect(allowed).toStrictEqual({
    operations: ['yard.dig', 'yard.plant'],
    triggers: ['post.arrived', 'clock.ticked'],
  });
});

test("#pickAllowed gives a thread that follows its starter the starter's column", () => {
  const allowed = pickAllowed(
    { kind: 'scripts', followed: '{"kind":"desk"}' },
    (kind) => (kind === 'desk' ? ['yard.dig', 'yard.mow'] : ['yard.fetch']),
    () => false,
  );

  expect(allowed).toStrictEqual({ operations: ['yard.dig', 'yard.mow'], triggers: [] });
});
