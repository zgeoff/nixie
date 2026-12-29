import { expect, test } from 'bun:test';
import { buildMockSkillEvent } from '../test-utils/build-mock-skill-event.ts';
import { createHeldSkills } from './create-held-skills.ts';

function setupTest() {
  return createHeldSkills();
}

test('it drops a skill when the replay feeds its erased current version after the older one', () => {
  const held = setupTest();

  held.projection.apply(
    buildMockSkillEvent({
      seq: 1,
      change: 'written',
      version: 1,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      },
    }),
  );

  held.projection.forget(buildMockSkillEvent({ seq: 2, change: 'edited', version: 2 }));

  expect(held.list()).toStrictEqual([]);
});

test.each([
  ['no files', { name: 'garden' }],
  ['files that fail the checks of a skill', { name: 'garden', files: { 'SKILL.md': 'Water.' } }],
])(
  'it leaves out a skill whose current version holds %s, and keeps the index going',
  (_case, body) => {
    const held = setupTest();

    held.projection.apply(
      buildMockSkillEvent({
        seq: 1,
        change: 'written',
        version: 1,
        body: {
          name: 'garden',
          files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
        },
      }),
    );

    held.projection.apply(buildMockSkillEvent({ seq: 2, change: 'edited', version: 2, body }));

    expect(held.list()).toStrictEqual([]);
  },
);

test('it keeps a skill when an older version is erased', () => {
  const held = setupTest();

  held.projection.apply(
    buildMockSkillEvent({
      seq: 1,
      change: 'written',
      version: 1,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      },
    }),
  );

  held.projection.apply(
    buildMockSkillEvent({
      seq: 2,
      change: 'edited',
      version: 2,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater daily.\n' },
      },
    }),
  );

  held.projection.forget(buildMockSkillEvent({ seq: 1, change: 'written', version: 1 }));

  expect(held.list().map((skill) => skill.body)).toStrictEqual(['Water daily.\n']);
});

test('it holds no skill once cleared', () => {
  const held = setupTest();

  held.projection.apply(
    buildMockSkillEvent({
      seq: 1,
      change: 'written',
      version: 1,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      },
    }),
  );

  held.projection.clear();

  expect(held.list()).toStrictEqual([]);
});
