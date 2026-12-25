import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startSkillsHost } from '../test-utils/start-skills-host.ts';

function setupTest() {
  return startSkillsHost();
}

test("it opens the assistant's change to a skill of yours beside your words", async () => {
  const ctx = await setupTest();

  await ctx.writeWords('you', 'garden', 'Water at dawn.');
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');

  const skills = await ctx.listSkills();

  const written = skills.find((skill) => skill.layer === 'assistant');

  const opened = await ctx.open(written?.skillID ?? '');

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      name: 'garden',
      layer: 'assistant',
      state: 'in-force',
      contents: [
        {
          path: 'SKILL.md',
          text: '---\nname: garden\ndescription: About garden.\n---\nWater at dusk.\n',
        },
      ],
      yours: [
        {
          path: 'SKILL.md',
          text: '---\nname: garden\ndescription: About garden.\n---\nWater at dawn.\n',
        },
      ],
      history: [{ kind: 'write', version: 1, actorID: 'assistant' }],
    },
  });
});

test('it opens an older version, and none that the skill never had', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('you', 'garden', 'Water at dawn.');
  await ctx.writeWords('you', 'garden', 'Water at dusk.');

  const [skill] = await ctx.listSkills();
  const first = await ctx.open(skill?.skillID ?? '', 1);
  const missing = await ctx.open(skill?.skillID ?? '', 3);

  expect({ first, missing }).toMatchObject({
    first: {
      kind: 'done',
      value: { contents: [{ text: expect.stringContaining('Water at dawn.') }], yours: null },
    },
    missing: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});

test("it opens no skill of yours behind the assistant's once you forget yours", async () => {
  const ctx = await setupTest();

  await ctx.writeWords('you', 'garden', 'Water at dawn.');
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');

  const skills = await ctx.listSkills();

  const yours = skills.find((skill) => skill.layer === 'yours');
  const written = skills.find((skill) => skill.layer === 'assistant');

  invariant(
    typeof yours?.skillID === 'string' && typeof written?.skillID === 'string',
    'both skills are listed',
  );

  await ctx.you().act('kernel.forget', { subject: { type: 'skills.skill', id: yours.skillID } });

  const opened = await ctx.open(written.skillID);
  const gone = await ctx.open(yours.skillID);

  expect({ opened, gone }).toMatchObject({
    opened: { kind: 'done', value: { yours: null } },
    gone: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});
