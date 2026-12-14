import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { checkSkillFiles } from './check-skill-files';
import { moduleSkills } from './module-skills';

function setupTest() {
  return {
    module: 'maps',
    name: 'route',
    text: '---\nname: route\ndescription: Finds a path.\n---\nChoose a path.\n',
    isEnabled: true,
  };
}

test('it keeps a module skill distinct from a personal copy and refreshes the version when the text changes', () => {
  const source = setupTest();

  moduleSkills.set([source]);

  const [original] = moduleSkills.select(['maps:route'], []);
  const personal = checkSkillFiles(source.name, [{ path: 'SKILL.md', text: source.text }]);

  moduleSkills.set([{ ...source, text: `${source.text}Start on foot.` }]);

  const [changed] = moduleSkills.select(['maps:route'], []);

  invariant(original && changed && 'skillHash' in personal);

  expect(original.name).toBe('maps:route');
  expect(original.skillHash).not.toBe(personal.skillHash);
  expect(changed.skillHash).not.toBe(original.skillHash);
});

test('it refuses a module skill whose frontmatter names a different skill', () => {
  const source = setupTest();

  expect(() => moduleSkills.set([{ ...source, name: 'path' }])).toThrowWithMessage(
    Error,
    /the name route differs from its folder name path/u,
  );
});

test('it drops registered module names between tests', () => {
  const ctx = setupTest();

  moduleSkills.set([ctx]);

  onTestFinished(() => {
    expect(moduleSkills.names()).toStrictEqual([]);
  });
});
