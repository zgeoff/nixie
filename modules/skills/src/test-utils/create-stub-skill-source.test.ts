import { expect, test } from 'bun:test';
import { createStubSkillSource } from './create-stub-skill-source';

function setupTest() {
  const stub = createStubSkillSource({
    repository: 'https://github.com/example/skills',
    files: {
      'skills/tides/SKILL.md': '# Tides\n',
      'skills/tides/.notes': 'draft\n',
      'skills/other/SKILL.md': '# Other\n',
    },
  });

  return { stub };
}

test("it reads one skill's folder and leaves out its dot paths", async () => {
  const ctx = setupTest();

  const read = await ctx.stub.source.readSkill(
    {
      repository: 'https://github.com/example/skills',
      path: 'skills/tides',
      commit: ctx.stub.commit,
    },
    { maxFileBytes: 1024, maxTotalBytes: 4096 },
  );

  expect(read).toStrictEqual({
    status: 'ok',
    repository: 'https://github.com/example/skills',
    skill: {
      files: [{ path: 'SKILL.md', text: '# Tides\n' }],
      skipped: ['.notes'],
      signature: { status: 'unsigned' },
    },
  });
});

test('it refuses a commit it does not hold', async () => {
  const ctx = setupTest();

  const read = await ctx.stub.source.readSkill(
    {
      repository: 'https://github.com/example/skills',
      path: 'skills/tides',
      commit: 'a'.repeat(40),
    },
    { maxFileBytes: 1024, maxTotalBytes: 4096 },
  );

  expect(read.status).toBe('refused');
});
