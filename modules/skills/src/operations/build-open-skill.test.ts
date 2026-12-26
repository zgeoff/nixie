import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { buildSkills } from '../test-utils/build-skills.ts';
import { listSkills } from '../test-utils/list-skills.ts';
import { writeSkill } from '../test-utils/write-skill.ts';

function setupTest() {
  return startTestDistribution(() => ({ features: [buildSkills().feature] as const }));
}

test("it opens the assistant's change to a skill of yours beside your words", async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');
  await writeSkill(ctx, 'conversation', 'garden', 'Water at dusk.');

  const skills = await listSkills(ctx);

  const written = skills.find((skill) => skill.layer === 'assistant');

  const opened = await ctx.owner.attempt('skills.open', { skillID: written?.skillID ?? '' });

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

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');
  await writeSkill(ctx, 'you', 'garden', 'Water at dusk.');

  const [skill] = await listSkills(ctx);

  const first = await ctx.owner.attempt('skills.open', {
    skillID: skill?.skillID ?? '',
    version: 1,
  });

  const missing = await ctx.owner.attempt('skills.open', {
    skillID: skill?.skillID ?? '',
    version: 3,
  });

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

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');
  await writeSkill(ctx, 'conversation', 'garden', 'Water at dusk.');

  const skills = await listSkills(ctx);

  const yours = skills.find((skill) => skill.layer === 'yours');
  const written = skills.find((skill) => skill.layer === 'assistant');

  invariant(
    typeof yours?.skillID === 'string' && typeof written?.skillID === 'string',
    'both skills are listed',
  );

  await ctx.kernel
    .capability()
    .act('kernel.forget', { subject: { type: 'skills.skill', id: yours.skillID } });

  const opened = await ctx.owner.attempt('skills.open', { skillID: written.skillID });
  const gone = await ctx.owner.attempt('skills.open', { skillID: yours.skillID });

  expect({ opened, gone }).toMatchObject({
    opened: { kind: 'done', value: { yours: null } },
    gone: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});
