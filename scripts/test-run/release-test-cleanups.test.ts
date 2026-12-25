import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';

// Each run goes through the root bunfig.toml, so it also proves that the repo's tests load the
// preload.
function setupTest() {
  const probe = join(createTempDir('test-cleanups').path, 'kettle.test.ts');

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

test('it lets go of what a cleanup reaches once its test ends', async () => {
  const ctx = setupTest();

  const result = await ctx.runProbe(`const kettles = [];

test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('it boils kettle %i', () => {
  const kettle = { isOn: true };

  kettles.push(new WeakRef(kettle));
  onTestFinished(() => { kettle.isOn = false; });
});

test('it counts the kettles', async () => {
  await new Promise((resolve) => setImmediate(resolve));
  Bun.gc(true);
  console.error('kept', kettles.filter((ref) => ref.deref() !== undefined).length);
});`);

  // The collector may still find the last one on the stack.
  expect(result).toStrictEqual({ exitCode: 0, stderr: expect.stringMatching(/^kept [01]$/mu) });
});

test('it runs the cleanups of a test in order, and waits for each', async () => {
  const ctx = setupTest();

  const result = await ctx.runProbe(`test('it boils', () => {
  onTestFinished(async () => {
    await new Promise((resolve) => setImmediate(resolve));
    console.error('the kettle is off');
  });
  onTestFinished(() => { console.error('the lid is shut'); });
});`);

  expect(result).toStrictEqual({
    exitCode: 0,
    stderr: expect.stringContaining('the kettle is off\nthe lid is shut\n'),
  });
});

test('it fails a test whose cleanup fails', async () => {
  const ctx = setupTest();

  const result = await ctx.runProbe(
    "test('it boils', () => { onTestFinished(async () => { throw new Error('the kettle is stuck'); }); });",
  );

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toIncludeMultiple(['the kettle is stuck', '(fail) it boils']);
});
