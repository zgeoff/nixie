import { expect, test } from 'bun:test';
import { formatPartName } from './format-part-name.ts';

test.each([
  ['safety', 'safety'],
  ['placementMemory', 'placement memory'],
  ['_template', 'Layout'],
])('it names the part %s as %s', (part, name) => {
  expect(formatPartName(part)).toBe(name);
});
