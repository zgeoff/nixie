import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { buildSkills } from '../test-utils/build-skills.ts';
import { listSkills } from '../test-utils/list-skills.ts';
import { openThread } from '../test-utils/open-thread.ts';
import { writeSkill } from '../test-utils/write-skill.ts';

function setupTest() {
  return startTestDistribution(() => ({ features: [buildSkills().feature] as const }));
}

test("it opens one skill with the user's write and the assistant's edit in its history", async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');
  await writeSkill(ctx, 'conversation', 'garden', 'Water at dusk.');

  const [written] = await listSkills(ctx);
  const opened = await ctx.owner.attempt('skills.open', { skillID: written?.skillID ?? '' });

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      name: 'garden',
      state: 'in-force',
      contents: [
        {
          path: 'SKILL.md',
          text: '---\nname: garden\ndescription: About garden.\n---\nWater at dusk.\n',
        },
      ],
      history: [
        { kind: 'edit', version: 2, actorID: 'assistant' },
        { kind: 'write', version: 1, actorID: expect.any(String) },
      ],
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
      value: { contents: [{ text: expect.stringContaining('Water at dawn.') }] },
    },
    missing: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});

test('it records a restore and its undo without changing the file version', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');

  await ctx.owner.attempt('skills.retire', { name: 'garden' });

  const [retired] = await listSkills(ctx);

  const skillID = retired?.skillID ?? '';

  await openThread(ctx, 'conversation').act('skills.restore', { name: 'garden' });

  const active = await ctx.owner.act('skills.open', { skillID });
  const [notice] = await ctx.owner.act('skills.notices', {});

  await ctx.owner.attempt('skills.retire', { name: 'garden' });

  const undone = await ctx.owner.act('skills.open', { skillID });

  expect(active).toMatchObject({
    state: 'in-force',
    history: [
      { kind: 'restore', changeID: notice?.changeID, version: 1 },
      { kind: 'retire', version: 1 },
      { kind: 'write', version: 1 },
    ],
  });

  expect(undone).toMatchObject({
    state: 'retired',
    version: active.version,
    contents: active.contents,
    history: [{ kind: 'retire', version: 1 }, ...active.history],
  });
});
