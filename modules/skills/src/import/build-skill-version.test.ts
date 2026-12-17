import { expect, test } from 'bun:test';
import { buildSkillVersion } from './build-skill-version.ts';

test("it gives an imported skill's body with the content hash of its files", () => {
  expect(
    buildSkillVersion('garden', {
      'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n',
    }),
  ).toStrictEqual({
    kind: 'checked',
    body: {
      name: 'garden',
      files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    },
    version: expect.stringMatching(/^[0-9a-f]{64}$/u),
  });
});

test('it refuses an imported skill whose name differs from its folder name, and says why', () => {
  expect(
    buildSkillVersion('garden', {
      'SKILL.md': '---\nname: orchard\ndescription: Prunes trees.\n---\nPrune.\n',
    }),
  ).toStrictEqual({
    kind: 'refused',
    problems: ['skills/garden/SKILL.md: the name orchard differs from its folder name garden'],
  });
});
