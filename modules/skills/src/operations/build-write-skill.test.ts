import { expect, test } from 'bun:test';
import { startSkillsHost } from '../test-utils/start-skills-host.ts';

function setupTest() {
  return startSkillsHost();
}

test("it refuses the assistant's write that would only bring back the skill you retired", async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water.');
  await ctx.you().act('skills.retire', { name: 'garden' });

  const written = await ctx.writeWords('conversation', 'garden', 'Water.');
  const skills = await ctx.listSkills();

  expect({ written, states: skills.map((skill) => skill.state) }).toStrictEqual({
    written: expect.objectContaining({
      kind: 'refused',
      sentence:
        'A retired version of garden holds the same text. Bring it back with skills_restore.',
    }),
    states: ['retired'],
  });
});

test('it refuses the retired text when the assistant writes it with other line ends', async () => {
  const ctx = await setupTest();

  const text = '---\nname: garden\ndescription: About garden.\n---\nWater.\n';
  const assistant = ctx.assistantIn('conversation');

  await assistant.act('skills.write', { name: 'garden', files: [{ path: 'SKILL.md', text }] });
  await ctx.you().act('skills.retire', { name: 'garden' });

  const written = await assistant.act('skills.write', {
    name: 'garden',
    files: [{ path: 'SKILL.md', text: text.replaceAll('\n', '\r\n') }],
  });

  const skills = await ctx.listSkills();

  expect({ kind: written.kind, states: skills.map((skill) => skill.state) }).toStrictEqual({
    kind: 'refused',
    states: ['retired'],
  });
});

test('it says that the retired text cannot come back while your skill has the name', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water.');
  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });
  await ctx.writeWords('you', 'garden', 'Mulch.');

  const written = await ctx.writeWords('conversation', 'garden', 'Water.');

  expect(written).toStrictEqual(
    expect.objectContaining({
      kind: 'refused',
      sentence:
        "A retired version of garden holds the same text. It can't come back while another skill of that name is in force.",
    }),
  );
});

test('it brings back your retired skill when you write the same text', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('you', 'garden', 'Water.');
  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.writeWords('you', 'garden', 'Water.');

  const skills = await ctx.listSkills();

  expect(skills.map((skill) => skill.state)).toStrictEqual(['in-force']);
});

test('it lets the assistant retire a skill that it wrote anew after you retired your words', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.writeWords('you', 'garden', 'Water at dusk.');
  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.writeWords('conversation', 'garden', 'Water at noon.');

  const retired = await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  expect(retired.kind).toBe('done');
});

test('it leaves no text of a write in its record once you forget the skill', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Feed the koi.');
  await ctx.writeWords('you', 'garden', 'Feed the goldfish.');

  const [skill] = await ctx.listSkills();

  await ctx.you().act('kernel.forget', {
    subject: { type: 'skills.skill', id: skill?.skillID ?? '' },
  });

  const activity = await ctx.you().act('kernel.activity', { limit: 100 });

  expect(JSON.stringify(activity)).not.toMatch(/koi|goldfish/u);
});
