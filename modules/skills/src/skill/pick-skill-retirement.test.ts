import { expect, test } from 'bun:test';
import { pickSkillRetirement } from './pick-skill-retirement';

test.each([
  { current: undefined, retired: true, expected: 'refused' },
  { current: 'later', retired: false, expected: 'refused' },
  { current: 'first', retired: true, expected: 'retire' },
  { current: 'first', retired: undefined, expected: 'retire' },
  { current: 'first', retired: false, expected: 'restore' },
])('it chooses $expected for current write $current and retired $retired', (row) => {
  expect(pickSkillRetirement(row.current, 'first', row.retired)).toBe(row.expected);
});
