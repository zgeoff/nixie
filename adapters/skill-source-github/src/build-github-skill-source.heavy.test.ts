import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildGitHubSkillSource } from './build-github-skill-source';
import { createStubGitHubRepo } from './test-utils/create-stub-github-repo';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-github-source-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const repo = await createStubGitHubRepo(directory, {
    owner: 'example',
    name: 'skills',
    files: { 'skills/tides/SKILL.md': '# Tides\n' },
  });

  return { repo, source: buildGitHubSkillSource(repo.readPage) };
}

test('it reads a skill through a repository address that ends in .git and returns the plain address', async () => {
  const ctx = await setupTest();

  const read = await ctx.source.readSkill(
    {
      repository: 'https://github.com/example/skills.git',
      path: 'skills/tides',
      commit: ctx.repo.commit,
    },
    { maxFileBytes: 1024, maxTotalBytes: 4096 },
  );

  expect(read).toStrictEqual({
    status: 'ok',
    repository: 'https://github.com/example/skills',
    skill: {
      files: [{ path: 'SKILL.md', text: '# Tides\n' }],
      skipped: [],
      signature: { status: 'unsigned' },
    },
  });
});

test('it refuses an address that is not a GitHub repository, with the form to give', async () => {
  const ctx = await setupTest();

  const read = await ctx.source.readSkill(
    {
      repository: 'https://gitlab.example/example/skills',
      path: 'skills/tides',
      commit: ctx.repo.commit,
    },
    { maxFileBytes: 1024, maxTotalBytes: 4096 },
  );

  expect(read).toStrictEqual({
    status: 'refused',
    reason:
      'https://gitlab.example/example/skills is not a GitHub repository URL; give one such as https://github.com/example/skills',
  });
});

test('it names itself for the tool that offers it', async () => {
  const ctx = await setupTest();

  expect(ctx.source).toMatchObject({
    label: 'GitHub',
    exampleRepository: 'https://github.com/example/skills',
  });
});

test('it refuses an address that is not a GitHub repository before it reads anything', async () => {
  const ctx = await setupTest();

  expect(ctx.source.refuseRepository('https://github.com/example/skills')).toBeNull();

  expect(ctx.source.refuseRepository('https://gitlab.example/example/skills')).toBe(
    'https://gitlab.example/example/skills is not a GitHub repository URL; give one such as https://github.com/example/skills',
  );
});
