import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The preload reads its command line from /proc, so the cases need a host that has one.
const hasProc = await Bun.file('/proc/self/cmdline').exists();

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-wide-run-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  await writeFile(
    join(directory, 'bunfig.toml'),
    `[test]\npreload = ["${join(import.meta.dir, 'refuse-wide-test-run.ts')}"]\n`,
  );

  await writeFile(
    join(directory, 'kettle.test.ts'),
    "import { expect, test } from 'bun:test';\n\ntest('the kettle boils', () => { expect(1).toBe(1); });\n",
  );

  await writeFile(
    join(directory, 'teapot.test.ts'),
    "import { expect, test } from 'bun:test';\n\ntest('the teapot pours', () => { expect(1).toBe(1); });\n",
  );

  const {
    CI: _ci,
    RIG_TEST_RUN: _marker,
    RIG_ALLOW_WIDE_RUN: _override,
    ...environment
  } = process.env;

  return {
    runTests: async (args: readonly string[]) => {
      const child = Bun.spawn([process.execPath, 'test', ...args], {
        cwd: directory,
        env: environment,
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const [exitCode, stderr] = await Promise.all([
        child.exited,
        new Response(child.stderr).text(),
      ]);

      return { exitCode, stderr };
    },
  };
}

test
  .skipIf(!hasProc)
  .each([[['--no-isolate']], [['--parallel=2', '--no-isolate', '.']], [['--parallel=2', '.']]])(
  'it refuses a bare bun test %p that names no test file',
  async (args) => {
    const ctx = await setupTest();
    const result = await ctx.runTests(args);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("so nixie's test preload refused `bun test");
  },
);

test
  .skipIf(!hasProc)
  .each([
    [['--no-isolate', './kettle.test.ts']],
    [['--parallel=2', '--no-isolate', './kettle.test.ts', './teapot.test.ts']],
    [['--parallel=2', './kettle.test.ts', './teapot.test.ts']],
  ])('it runs a bare bun test %p that names only test files', async (args) => {
  const ctx = await setupTest();
  const result = await ctx.runTests(args);

  expect(result).toMatchObject({ exitCode: 0 });
});
