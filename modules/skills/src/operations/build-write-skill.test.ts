import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startSkillsHost } from '../test-utils/start-skills-host.ts';

function setupTest() {
  return startSkillsHost();
}

test('it brings back a skill that you retired when the assistant writes the same text', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water.');
  await ctx.you().act('skills.retire', { name: 'garden' });

  const written = await ctx.writeWords('conversation', 'garden', 'Water.');
  const skills = await ctx.listSkills();

  expect({
    kind: written.kind,
    skills: skills.map((skill) => [skill.state, skill.number]),
  }).toStrictEqual({ kind: 'done', skills: [['in-force', 1]] });
});

test("it writes a skill of your own behind the assistant's, which stays in front as it was", async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.writeWords('you', 'garden', 'Water at dusk.');
  await ctx.writeWords('you', 'garden', 'Water at noon.');

  const skills = await ctx.listSkills();
  const words = await ctx.readWords('conversation', 'garden');

  expect({
    skills: skills.map((skill) => [skill.layer, skill.state, skill.number]),
    words,
  }).toStrictEqual({
    skills: [
      ['assistant', 'in-force', 1],
      ['yours', 'stood-in-for', 2],
    ],
    words: 'Water at dawn.\n',
  });
});

test("it refuses your write that names the version of the assistant's skill, because yours is another one", async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  const refused = await ctx.you().act('skills.write', {
    name: 'garden',
    version: written.value.version,
    files: [{ path: 'SKILL.md', text: '---\nname: garden\ndescription: Beds.\n---\nWater.\n' }],
  });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'stale', version: null } });
});

test('it brings back your retired skill when you write the same text', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('you', 'garden', 'Water.');
  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.writeWords('you', 'garden', 'Water.');

  const skills = await ctx.listSkills();

  expect(skills.map((skill) => skill.state)).toStrictEqual(['in-force']);
});

test('it leaves no text of a write in its record once you forget the skill', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Feed the koi.');
  await ctx.writeWords('conversation', 'garden', 'Feed the goldfish.');

  const [skill] = await ctx.listSkills();

  await ctx.you().act('kernel.forget', {
    subject: { type: 'skills.skill', id: skill?.skillID ?? '' },
  });

  const activity = await ctx.you().act('kernel.activity', { limit: 100 });

  expect(JSON.stringify(activity)).not.toMatch(/koi|goldfish/u);
});

test('it leaves no text or name in the record of an edit, a retirement or a restore once you forget the skill', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'koi-pond', 'Feed them.');

  invariant(written.kind === 'done', 'the skill was written');

  const [skill] = await ctx.listSkills();

  const assistant = ctx.assistantIn('conversation');

  const edited = await assistant.act('skills.edit', {
    name: 'koi-pond',
    version: written.value.version,
    append: 'Call the goldfish.',
  });

  const retired = await assistant.act('skills.retire', { name: 'koi-pond' });
  const restored = await assistant.act('skills.restore', { name: 'koi-pond' });

  await ctx.you().act('kernel.forget', {
    subject: { type: 'skills.skill', id: skill?.skillID ?? '' },
  });

  const log = await ctx.testHost.readOpenedLog();

  const operations = new Set<unknown>(['skills.edit', 'skills.retire', 'skills.restore']);

  const kept = log.filter((entry) => operations.has(entry.envelope.clear['operation']));
  const texts = kept.flatMap((entry) => entry.texts).join('\n');

  expect({
    done: [edited, retired, restored].map((result) => result.kind),
    hasRecords: kept.length > 0,
    words: texts.match(/goldfish|koi-pond/gu),
  }).toStrictEqual({ done: ['done', 'done', 'done'], hasRecords: true, words: null });
});

test("it never names the skill of a card in the clear part of the card's events", async () => {
  const ctx = await startSkillsHost({ asks: ['skills.write'] });

  await ctx.writeWords('conversation', 'koi-pond', 'Feed them.');
  await ctx.writeWords('conversation', 'koi-pond', 'Feed them twice.');

  const log = await ctx.testHost.readOpenedLog();

  const kinds = log.map((entry) => entry.envelope.kind);
  const clear = JSON.stringify(log.map((entry) => entry.envelope.clear));

  expect({
    raised: kinds.filter((kind) => kind === 'kernel.question-raised').length,
    withdrawn: kinds.filter((kind) => kind === 'kernel.question-withdrawn').length,
    isNamed: clear.includes('koi-pond'),
  }).toStrictEqual({ raised: 2, withdrawn: 1, isNamed: false });
});
