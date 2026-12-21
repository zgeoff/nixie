import { expect, test } from 'bun:test';
import { isBroughtReach } from './is-brought-reach.ts';
import { toBroughtReach } from './to-brought-reach.ts';

test.each([
  [toBroughtReach('garden'), true],
  ['garden.water', false],
  ['what garden.water does', false],
])('#isBroughtReach tells whether %s stands for what a feature brings', (name, isBrought) => {
  expect(isBroughtReach(name)).toBe(isBrought);
});
