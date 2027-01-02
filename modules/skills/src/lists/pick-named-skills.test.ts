import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { pickNamedSkills } from './pick-named-skills.ts';

test.each([
  ['every name for you, one that is off too', { isYou: true, listed: null }, ['garden', 'cellar']],
  ['the names that are on for the conversation', { isYou: false, listed: 'all' }, ['garden']],
  [
    'only the names on its own list for a thread',
    { isYou: false, listed: ['garden', 'cellar'] },
    ['garden'],
  ],
  ['no name for a thread with no skills', { isYou: false, listed: null }, []],
] as const)('#pickNamedSkills lets through %s', (_case, asker, givable) => {
  const skills = [
    buildMockListedSkill({ name: 'garden' }),
    buildMockListedSkill({ name: 'cellar', isOn: false }),
    buildMockListedSkill({ name: 'attic', state: 'retired' }),
  ];

  const passed = ['garden', 'cellar', 'attic', 'Garden'].filter(
    (name) => pickNamedSkills(skills, asker, [name]).kind === 'found',
  );

  expect(passed).toStrictEqual([...givable]);
});

test('#pickNamedSkills gives each unknown name once, beside those that could be given', () => {
  const picked = pickNamedSkills(
    [buildMockListedSkill({ name: 'orchard' }), buildMockListedSkill({ name: 'garden' })],
    { isYou: false, listed: 'all' },
    ['garden', 'cellar', 'cellar'],
  );

  expect(picked).toStrictEqual({
    kind: 'unknown',
    unknown: ['cellar'],
    skills: ['garden', 'orchard'],
  });
});
