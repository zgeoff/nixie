import { expect, test } from 'bun:test';
import { pickAllowed } from './pick-allowed.ts';

test.each([
  [
    'the whole column for a thread with no run and no starter',
    { operations: null, withheld: '[]' },
    ['yard.dig', 'yard.fetch', 'yard.plant'],
  ],
  [
    'only what its run was given',
    { operations: '["yard.dig","yard.plant"]', withheld: '[]' },
    ['yard.dig', 'yard.plant'],
  ],
  [
    'nothing its starter was not given',
    { operations: null, withheld: '["yard.fetch"]' },
    ['yard.dig', 'yard.plant'],
  ],
  [
    'what both its run and its starter allow',
    { operations: '["yard.dig","yard.fetch"]', withheld: '["yard.fetch"]' },
    ['yard.dig'],
  ],
])('#pickAllowed allows %s', (_case, facts, operations) => {
  const allowed = pickAllowed(
    { kind: 'desk', only_uses: '[]', inherited_uses: '[]', followed: null, ...facts },
    () => ['yard.dig', 'yard.fetch', 'yard.plant'],
    () => false,
  );

  expect(allowed).toStrictEqual({ operations, triggers: [], onlyUses: [] });
});

test.each([
  [
    'the triggers of the column apart from its operations',
    { operations: null, withheld: '[]' },
    { operations: ['yard.dig'], triggers: ['post.arrived', 'clock.ticked'] },
  ],
  [
    'only the triggers its run was given',
    { operations: '["yard.dig","clock.ticked"]', withheld: '[]' },
    { operations: ['yard.dig'], triggers: ['clock.ticked'] },
  ],
  [
    'no trigger its starter was not given',
    { operations: null, withheld: '["post.arrived"]' },
    { operations: ['yard.dig'], triggers: ['clock.ticked'] },
  ],
])('#pickAllowed allows %s', (_case, facts, names) => {
  const allowed = pickAllowed(
    { kind: 'desk', only_uses: '[]', inherited_uses: '[]', followed: null, ...facts },
    () => ['yard.dig', 'post.arrived', 'clock.ticked'],
    (name) => name === 'post.arrived' || name === 'clock.ticked',
  );

  expect(allowed).toStrictEqual({ ...names, onlyUses: [] });
});

test("#pickAllowed gives a thread that follows its starter the starter's column, less what either was not given", () => {
  const allowed = pickAllowed(
    {
      kind: 'scripts',
      operations: '["yard.dig","yard.plant"]',
      withheld: '["yard.fetch"]',
      inherited_uses: '[]',
      only_uses: '[]',
      followed: '{"kind":"desk","operations":["yard.dig","yard.fetch","yard.mow"],"limits":[]}',
    },
    (kind) => (kind === 'desk' ? ['yard.dig', 'yard.fetch', 'yard.plant', 'yard.mow'] : []),
    () => false,
  );

  expect(allowed).toStrictEqual({ operations: ['yard.dig'], triggers: [], onlyUses: [] });
});

test('#pickAllowed holds a thread to its starter onlyUses and its run onlyUses', () => {
  const allowed = pickAllowed(
    {
      kind: 'desk',
      operations: null,
      withheld: '[]',
      followed: null,
      inherited_uses: '[{"type":"yard.seed","in":["peas","beans"]}]',
      only_uses: '[{"type":"yard.seed","in":["peas"]}]',
    },
    () => ['yard.dig', 'yard.fetch', 'yard.plant'],
    () => false,
  );

  expect(allowed).toStrictEqual({
    operations: ['yard.dig', 'yard.fetch', 'yard.plant'],
    triggers: [],
    onlyUses: [
      { type: 'yard.seed', in: ['peas', 'beans'] },
      { type: 'yard.seed', in: ['peas'] },
    ],
  });
});
