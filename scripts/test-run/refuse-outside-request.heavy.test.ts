import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';

// Each run goes through the root bunfig.toml, so it also proves that the repo's tests load the guard.
function setupTest() {
  const probe = join(createTempDir('outside-request').path, 'kettle.test.ts');

  return {
    runProbe: async (body: string) => {
      await Bun.write(probe, `import { onTestFinished, test } from 'bun:test';\n\n${body}\n`);

      const child = Bun.spawn([process.execPath, 'test', probe], {
        cwd: join(import.meta.dir, '../..'),
        stdout: 'ignore',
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

test('it fails a test that sends a request to an outside host, even when the code catches the refusal', async () => {
  const ctx = setupTest();

  const result = await ctx.runProbe(
    "test('it boils', async () => { await fetch('https://kettle.invalid/boil').catch(() => null); });",
  );

  expect(result).toStrictEqual({
    exitCode: 1,
    stderr: expect.stringContaining(
      'the test sent a request to an outside host:\n  GET https://kettle.invalid/boil',
    ),
  });
});

test('it passes the test after one that failed for its request', async () => {
  const ctx = setupTest();

  const result = await ctx.runProbe(
    "test('it boils', async () => { await fetch('https://kettle.invalid/boil').catch(() => null); });\ntest('it pours', () => {});",
  );

  expect(result.stderr).toIncludeMultiple(['(fail) it boils', '1 pass', '1 fail']);
});

test('it fails the test whose cleanup sends the request, and passes the next one', async () => {
  const ctx = setupTest();

  const result = await ctx.runProbe(
    "test('it boils', () => { onTestFinished(async () => { await fetch('https://kettle.invalid/boil').catch(() => null); }); });\ntest('it pours', () => {});",
  );

  expect(result.stderr).toIncludeMultiple(['(fail) it boils', '1 pass', '1 fail']);
});

test("it runs the failed test's own cleanup", async () => {
  const ctx = setupTest();

  const result = await ctx.runProbe(
    "test('it boils', async () => { onTestFinished(() => { console.error('the kettle is off'); }); await fetch('https://kettle.invalid/boil').catch(() => null); });",
  );

  expect(result.stderr).toIncludeMultiple(['the kettle is off', '(fail) it boils']);
});
