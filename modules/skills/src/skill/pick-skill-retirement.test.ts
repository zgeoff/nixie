import { expect, test } from 'bun:test';
import { pickSkillRetirement } from './pick-skill-retirement';

test.each([
  { change: {}, retired: true, expected: 'retire' },
  { change: {}, retired: undefined, expected: 'retire' },
  { change: { writeID: 'later' }, retired: true, expected: 'refused' },
  { change: { hasSource: true }, retired: true, expected: 'refused' },
  { change: { isOwnerEdited: true }, retired: true, expected: 'refused' },
  { change: { isActive: false }, retired: true, expected: 'refused' },
  { change: {}, retired: false, expected: 'refused' },
  { change: { isRetired: true, isNameFree: true }, retired: false, expected: 'refused' },
  { change: { isRetired: true, isAssistantRetired: true }, retired: false, expected: 'refused' },
  {
    change: { isRetired: true, isNameFree: true, isAssistantRetired: true },
    retired: false,
    expected: 'restore',
  },
])('it chooses $expected for $change with retired $retired', (row) => {
  const facts = {
    writeID: 'first',
    hasSource: false,
    isActive: row.retired !== false,
    isNameFree: false,
    isRetired: false,
    isOwnerEdited: false,
    isAssistantRetired: false,
    ...row.change,
  };

  expect(pickSkillRetirement(facts, 'first', row.retired)).toBe(row.expected);
});
