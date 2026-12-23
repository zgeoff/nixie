import { expect, test } from 'bun:test';
import { join } from 'node:path';

function setupTest() {
  const modulePath = JSON.stringify(join(import.meta.dir, 'watch-process-faults.ts'));

  return {
    // The handlers belong to a whole process, so each case runs in one of its own.
    run: async (fault: string) => {
      const program = `
        const { watchProcessFaults } = await import(${modulePath});
        watchProcessFaults({ process, print: (line) => console.log(line), clock: { now: () => 0 } });
        ${fault}
        await Bun.sleep(20);
        console.log('went on');
      `;

      const child = Bun.spawn([process.execPath, '-e', program], {
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const [stdout, stderr, code] = await Promise.all([
        child.stdout.text(),
        child.stderr.text(),
        child.exited,
      ]);

      return { stdout, stderr, code };
    },
  };
}

test.each([
  ['a promise that nobody waits on', "void Promise.reject(new TypeError('marrowfat'));"],
  ['a throw in a timer', "setTimeout(() => { throw new TypeError('marrowfat'); }, 1);"],
])('it logs the class of %s and nothing else, goes on, and exits 1', async (_name, fault) => {
  const ctx = setupTest();

  const ran = await ctx.run(fault);

  expect(ran).toStrictEqual({
    stdout:
      '{"time":"1970-01-01T00:00:00.000Z","event":"process.uncaught_error","level":"error","error":"TypeError"}\nwent on\n',
    stderr: '',
    code: 1,
  });
});
