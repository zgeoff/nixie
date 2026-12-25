import { expect, test } from 'bun:test';
import { formatPartName } from './format-part-name.ts';

test.each([
  ['disk', 'Disk'],
  ['sandboxes', 'Sandbox host'],
  ['prompts', 'Instructions'],
  ['greenhouse', 'greenhouse'],
  ['constructor', 'constructor'],
])('it names the part %s as %s', (part, name) => {
  expect(formatPartName(part)).toBe(name);
});
