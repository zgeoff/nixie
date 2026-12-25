import { expect, test } from 'bun:test';
import { formatSkillPlace } from './format-skill-place.ts';

test.each([
  [{ layer: 'yours', state: 'in-force' }, 'Yours'],
  [{ layer: 'included', state: 'in-force' }, 'Comes with nixie'],
  [{ layer: 'assistant', state: 'retired' }, "The assistant's · Retired"],
  [
    { layer: 'yours', state: 'stood-in-for' },
    "Yours · The assistant's skill of this name stands in for it",
  ],
] as const)('#formatSkillPlace reads %o as %s', (skill, text) => {
  expect(formatSkillPlace(skill)).toBe(text);
});
