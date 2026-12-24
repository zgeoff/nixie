import { expect, test } from 'bun:test';
import { pickGuidance } from './pick-guidance.ts';

test.each([
  ['Waters a bed. Use it at dawn.', 'Waters a bed.'],
  ['Lists the beds. dry says which need water.', 'Lists the beds.'],
  ['Waters 2.5 litres into a bed', 'Waters 2.5 litres into a bed'],
  ['Waters a bed\n  at dawn. Use it often.', 'Waters a bed at dawn.'],
  [`Rakes${String.fromCodePoint(1).repeat(3)}a bed.`, 'Rakes a bed.'],
  [`Rakes a bed${String.fromCodePoint(0xd8_00)}.`, `Rakes a bed${String.fromCodePoint(0xff_fd)}.`],
  ['', ''],
  ['x'.repeat(401), `${'x'.repeat(400)}…`],
])('it takes the first sentence of %j', (description, guidance) => {
  expect(pickGuidance(description)).toBe(guidance);
});
