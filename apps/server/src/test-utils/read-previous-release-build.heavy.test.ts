import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { readPreviousReleaseBuild } from './read-previous-release-build';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-previous-build-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const repoRoot = join(directory, 'repo');

  await mkdir(join(repoRoot, 'apps', 'server', 'src'), { recursive: true });
  await mkdir(join(repoRoot, 'modules', 'sandbox', 'src', 'sandbox'), { recursive: true });

  const git = async (...args: string[]): Promise<void> => {
    await $`git -c user.name=tester -c user.email=tester@example.test -c commit.gpgsign=false -c tag.gpgsign=false ${args}`
      .cwd(repoRoot)
      .quiet();
  };

  await git('init', '--quiet', '--initial-branch=main');

  await Bun.write(join(repoRoot, 'package.json'), '{"name":"fixture","private":true}\n');
  await $`${process.execPath} install`.cwd(repoRoot).quiet();

  const tagRelease = async (
    script: string,
    imageKeys: readonly string[] = ['conversation', 'fetch'],
  ): Promise<void> => {
    await Bun.write(join(repoRoot, 'apps', 'server', 'src', 'run-release-build.ts'), script);

    await Bun.write(
      join(repoRoot, 'apps', 'server', 'src', 'release', 'write-release-bundle.ts'),
      `import { mkdir } from 'node:fs/promises';
export async function writeReleaseBundle(outdir: string, isTestBuild: boolean) {
  await mkdir(outdir, { recursive: true });
  await Bun.write(outdir + '/main.js', 'console.log("previous test build: ' + String(isTestBuild) + '");');
}
`,
    );

    await Bun.write(
      join(repoRoot, 'modules', 'sandbox', 'src', 'sandbox', 'sandbox-image-keys.ts'),
      `export const sandboxImageKeys = ${JSON.stringify(imageKeys)} as const;\n`,
    );

    await git('add', '--all');
    await git('commit', '-m', 'release');
    await git('tag', 'v1.0.0');
    await git('commit', '--allow-empty', '-m', 'next');
  };

  return {
    location: { repoRoot, parentDir: join(directory, 'cache') },
    tagWorkingRelease: (imageKeys?: readonly string[]) =>
      tagRelease(
        `import { mkdir } from 'node:fs/promises';
const outdir = process.argv[2];
await mkdir(outdir, { recursive: true });
await Bun.write(outdir + '/main.js', 'console.log("previous release");');
`,
        imageKeys,
      ),
    tagFailingRelease: () => tagRelease('process.exit(3);\n'),
    countWorktrees: async () => {
      const listing = await $`git worktree list --porcelain`.cwd(repoRoot).text();

      return listing.match(/^worktree /gmu)?.length ?? 0;
    },
    readCachedBuilds: async () => {
      const entries = await readdir(join(directory, 'cache'));

      return entries.filter((entry) => !entry.endsWith('.building'));
    },
  };
}

test('it builds the previous release and its test build from a checkout of its tag, with no worktree', async () => {
  const ctx = await setupTest();

  await ctx.tagWorkingRelease();

  const build = await readPreviousReleaseBuild(ctx.location);
  const entryText = await Bun.file(build.entry).text();
  const testEntryText = await Bun.file(build.testEntry).text();
  const worktreeCount = await ctx.countWorktrees();

  expect(build).toStrictEqual({
    tag: 'v1.0.0',
    entry: expect.stringMatching(/\/out\/main\.js$/u),
    testEntry: expect.stringMatching(/\/out\/test\/main\.js$/u),
    imageKeys: ['conversation', 'fetch'],
    times: {
      checkoutMs: expect.toBeNumber(),
      installMs: expect.toBeNumber(),
      buildMs: expect.toBeNumber(),
    },
  });

  expect(entryText).toBe('console.log("previous release");');
  expect(testEntryText).toBe('console.log("previous test build: true");');
  expect(worktreeCount).toBe(1);
});

test('it reuses a cached build and reports that no phase ran', async () => {
  const ctx = await setupTest();

  await ctx.tagWorkingRelease();

  const first = await readPreviousReleaseBuild(ctx.location);
  const second = await readPreviousReleaseBuild(ctx.location);

  expect(second).toStrictEqual({
    tag: 'v1.0.0',
    entry: first.entry,
    testEntry: first.testEntry,
    imageKeys: ['conversation', 'fetch'],
    times: null,
  });
});

test("it gives the image keys of the release's own tuple at its tag", async () => {
  const ctx = await setupTest();

  await ctx.tagWorkingRelease(['conversation', 'fetch', 'code']);

  const build = await readPreviousReleaseBuild(ctx.location);

  expect(build.imageKeys).toStrictEqual(['conversation', 'fetch', 'code']);
});

test('it leaves no worktree and caches nothing when the build fails', async () => {
  const ctx = await setupTest();

  await ctx.tagFailingRelease();

  await expect(readPreviousReleaseBuild(ctx.location)).rejects.toThrow();

  const worktreeCount = await ctx.countWorktrees();
  const cached = await ctx.readCachedBuilds();

  expect(worktreeCount).toBe(1);
  expect(cached).toStrictEqual([]);
});
