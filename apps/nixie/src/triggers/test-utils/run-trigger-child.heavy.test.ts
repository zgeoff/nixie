import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-trigger-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    run: async (moment: string, source: string) => {
      const child = Bun.spawn(
        [
          'bun',
          join(import.meta.dir, 'run-trigger-child.ts'),
          moment,
          join(folder, 'nixie.db'),
          source,
        ],
        { stdout: 'pipe', stderr: 'inherit' },
      );

      onTestFinished(() => {
        child.kill('SIGKILL');
      });

      const printed = await new Response(child.stdout).text();

      await child.exited;

      const kept: unknown = printed === '' ? null : JSON.parse(printed);

      return { signal: child.signalCode, kept };
    },
  };
}

test.each([
  {
    source: 'letters',
    moment: 'in-the-commit',
    news: 'letters.arrived {"sender":"robin","subject":"beans"}',
  },
  {
    source: 'letters',
    moment: 'after-the-commit',
    news: 'letters.arrived {"sender":"robin","subject":"beans"}',
  },
  {
    source: 'letters',
    moment: 'before-the-work',
    news: 'letters.arrived {"sender":"robin","subject":"beans"}',
  },
  { source: 'time', moment: 'in-the-commit', news: 'time.came {"atMs":1927875600000,"missed":0}' },
  {
    source: 'time',
    moment: 'before-the-work',
    news: 'time.came {"atMs":1927875600000,"missed":0}',
  },
])('it runs once for one firing of $source, killed $moment', async (row) => {
  const ctx = setupTest();

  const cut = await ctx.run(row.moment, row.source);
  const resumed = await ctx.run('resume', row.source);

  expect({ cut, resumed }).toStrictEqual({
    cut: { signal: 'SIGKILL', kept: null },
    resumed: {
      signal: null,
      kept: { runs: 1, running: 0, heard: [['Do it.', row.news]] },
    },
  });
});
