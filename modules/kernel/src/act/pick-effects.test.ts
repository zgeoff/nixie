import { expect, test } from 'bun:test';
import { pickEffects } from './pick-effects.ts';

test.each([
  ['the effects its impact names', { effects: ['garden.dig'] }, ['garden.dig']],
  ['every declared effect when its impact names none', {}, ['garden.dig', 'garden.sow']],
  [
    'every declared effect when its impact lists none',
    { effects: [] },
    ['garden.dig', 'garden.sow'],
  ],
] as const)('it gives an action %s', (_title, impact, expected) => {
  const effects = pickEffects({ effects: ['garden.dig', 'garden.sow'] }, impact);

  expect(effects).toStrictEqual([...expected]);
});
