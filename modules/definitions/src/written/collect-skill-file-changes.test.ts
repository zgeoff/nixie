import { expect, test } from 'bun:test';
import { collectSkillFileChanges } from './collect-skill-file-changes';

test.each([
  {
    title: 'every file as added when nothing came before',
    before: null,
    after: new Map(Object.entries({ 'SKILL.md': '# Tides\n' })),
    expected: [{ path: 'SKILL.md', before: null, after: '# Tides\n' }],
  },
  {
    title: 'only the file whose text changed',
    before: new Map(Object.entries({ 'SKILL.md': '# Tides\n', 'ports.md': 'Hobart\n' })),
    after: new Map(Object.entries({ 'SKILL.md': '# Tides\nBy port.\n', 'ports.md': 'Hobart\n' })),
    expected: [{ path: 'SKILL.md', before: '# Tides\n', after: '# Tides\nBy port.\n' }],
  },
  {
    title: 'an added and a removed file, in path order',
    before: new Map(Object.entries({ 'zones.md': 'East\n', 'SKILL.md': '# Tides\n' })),
    after: new Map(Object.entries({ 'SKILL.md': '# Tides\n', 'added.md': 'New\n' })),
    expected: [
      { path: 'added.md', before: null, after: 'New\n' },
      { path: 'zones.md', before: 'East\n', after: null },
    ],
  },
  {
    title: 'nothing when the versions hold the same files',
    before: new Map(Object.entries({ 'SKILL.md': '# Tides\n' })),
    after: new Map(Object.entries({ 'SKILL.md': '# Tides\n' })),
    expected: [],
  },
])('it lists $title', (row) => {
  expect(collectSkillFileChanges(row.before, row.after)).toStrictEqual(row.expected);
});
