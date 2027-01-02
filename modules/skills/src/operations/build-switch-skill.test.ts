import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { buildSkills } from '../test-utils/build-skills.ts';
import { listSkills } from '../test-utils/list-skills.ts';
import { readSkill } from '../test-utils/read-skill.ts';
import { writeSkill } from '../test-utils/write-skill.ts';

function setupTest() {
  return startTestDistribution(() => ({
    features: [
      buildSkills({
        lists: new Map([
          ['thread-1', ['garden']],
          ['other-1', null],
        ]),
      }).feature,
    ] as const,
  }));
}

test('it takes a skill off for the conversation, and leaves it to a thread that names it', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water.');

  const switched = await ctx.owner.attempt('skills.switch', { name: 'garden', isOn: false });

  const reads = {
    conversation: await readSkill(ctx, 'conversation', 'garden'),
    helper: await readSkill(ctx, 'thread-1', 'garden'),
    you: await readSkill(ctx, 'you', 'garden'),
  };

  expect({ switched, reads }).toMatchObject({
    switched: { kind: 'done', value: { isOn: false } },
    reads: { conversation: 'not-listed', helper: 'Water.\n', you: 'Water.\n' },
  });
});

test('it keeps the switch across a restart', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water.');

  await ctx.owner.attempt('skills.switch', { name: 'garden', isOn: false });
  await ctx.restart();

  const skills = await listSkills(ctx);

  expect(skills.map((skill) => skill.isOn)).toStrictEqual([false]);
});

test('it keeps a skill off after the user writes a new version', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');

  await ctx.owner.attempt('skills.switch', { name: 'garden', isOn: false });

  await writeSkill(ctx, 'you', 'garden', 'Water at noon.');

  const skills = await listSkills(ctx);

  expect(skills.map((skill) => [skill.state, skill.isOn, skill.number])).toStrictEqual([
    ['in-force', false, 2],
  ]);
});

test('it never lets a switch be forgotten, so the skill stays off', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water.');

  await ctx.owner.attempt('skills.switch', { name: 'garden', isOn: false });

  const log = await ctx.kernel.readOpenedLog();

  const switched = log.find((entry) => entry.envelope.kind === 'skills.switched');

  invariant(switched !== undefined, 'the switch was recorded');

  const forgotten = await ctx.kernel
    .capability()
    .act('kernel.forget', { subject: switched.envelope.subject });

  const skills = await listSkills(ctx);

  expect({ forgotten, isOn: skills.map((skill) => skill.isOn) }).toMatchObject({
    forgotten: { kind: 'refused', refusal: { code: 'never-forgotten' } },
    isOn: [false],
  });
});

test('it refuses a name that no skill has', async () => {
  const ctx = await setupTest();
  const switched = await ctx.owner.attempt('skills.switch', { name: 'garden', isOn: false });

  expect(switched).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it gives a thread of any other feature no skill, and lets it write under a free name', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water.');

  const read = await readSkill(ctx, 'other-1', 'garden');
  const taken = await writeSkill(ctx, 'other-1', 'garden', 'Dig.');
  const free = await writeSkill(ctx, 'other-1', 'cellar', 'Turn the bottles.');

  expect({ read, taken, free }).toMatchObject({
    read: 'not-listed',
    taken: { kind: 'refused', refusal: { kind: 'not-listed', skill: 'garden' } },
    free: { kind: 'done' },
  });
});
