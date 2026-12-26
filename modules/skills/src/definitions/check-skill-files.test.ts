import { expect, test } from 'bun:test';
import { checkSkillFiles } from './check-skill-files.ts';

test.each([
  ['a plain path', ['SKILL.md', 'references/fields.md'], []],
  [
    'a path outside the folder',
    ['SKILL.md', '../other.md'],
    ["../other.md: the path is outside the skill's folder"],
  ],
  ['an absolute path', ['/SKILL.md'], ["/SKILL.md: the path is outside the skill's folder"]],
  [
    'a ./ path',
    ['./SKILL.md'],
    ['./SKILL.md: write the path in its plain form, with no ./, // or final /'],
  ],
  [
    'a dot part',
    ['SKILL.md', '.cache/x.md'],
    ['.cache/x.md: a path with a part that starts with a dot is never read'],
  ],
  [
    'a name that an object of files drops',
    ['SKILL.md', '__proto__'],
    ['__proto__: choose another name, because nixie cannot keep a file of this one'],
  ],
  [
    'two paths that differ by case',
    ['SKILL.md', 'skill.md'],
    ['skill.md: the path names a file that an earlier path names'],
  ],
  [
    'a file used as a folder',
    ['SKILL.md', 'notes', 'notes/a.md'],
    ['notes: the path names a file that another path uses as a folder'],
  ],
  [
    'a file used as a folder, with a path that sorts between them',
    ['SKILL.md', 'Notes/a/b.md', 'notes-old', 'notes'],
    ['notes: the path names a file that another path uses as a folder'],
  ],
])('#checkSkillFiles gives the problems of %s', (_case, paths, problems) => {
  expect(checkSkillFiles(paths)).toStrictEqual(problems);
});
