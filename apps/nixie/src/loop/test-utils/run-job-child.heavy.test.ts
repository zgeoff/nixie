import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-job-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const texts = z.array(z.string());
  const printedSchema = z.object({ requests: texts, starts: z.int(), kept: z.string() });
  const childPath = join(import.meta.dir, 'run-job-child.ts');
  const preloadPath = join(import.meta.dir, 'kill-before-commit-preload.ts');

  const spawnChild = (hours: number, runs: number, killedKind: string | null) => {
    const preload = killedKind === null ? [] : ['--preload', preloadPath];

    const child = Bun.spawn(
      [
        'bun',
        ...preload,
        childPath,
        store.dataPath,
        store.rootKeyPath,
        String(hours),
        String(runs),
      ],
      {
        stdout: 'pipe',
        stderr: 'inherit',
        env: {
          ...Bun.env,
          NIXIE_KILL_MARK: join(folder, 'mark.json'),
          NIXIE_KILL_KIND: killedKind ?? '',
        },
      },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    // Runs nixie that many hours on until its job has ended that many runs, then kills it.
    runThenKill: async (hours: number, runs: number) => {
      const child = spawnChild(hours, runs, null);
      let printed = '';

      for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
        printed += chunk;

        if (printed.includes('"kept"') && printed.endsWith('\n')) {
          break;
        }
      }

      child.kill('SIGKILL');

      await child.exited;

      const parsed: unknown = JSON.parse(printed.trim().split('\n').at(-1) ?? '');

      return printedSchema.parse(parsed);
    },

    // Runs nixie until the commit that opens the job's next run, and dies inside it.
    killInStart: async (hours: number, runs: number) => {
      const child = spawnChild(hours, runs, 'agent.cleared');

      await child.exited;

      return child.signalCode;
    },
  };
}

test('it starts the second run of a job afresh after a kill between the two, and keeps both to read', async () => {
  const ctx = await setupTest();

  await ctx.runThenKill(0, 0);
  await ctx.runThenKill(1, 1);

  const second = await ctx.runThenKill(2, 2);

  expect({
    requests: second.requests.length,
    knows: second.requests.join('').includes('Counted at hour 1'),
    starts: second.starts,
    kept: ['Counted at hour 1', 'Counted at hour 2'].map((words) => second.kept.includes(words)),
  }).toStrictEqual({ requests: 1, knows: false, starts: 1, kept: [true, true] });
});

test('it starts the second run afresh once, when a kill lands inside the commit that opens it', async () => {
  const ctx = await setupTest();

  await ctx.runThenKill(0, 0);
  await ctx.runThenKill(1, 1);

  const signal = await ctx.killInStart(2, 2);
  const second = await ctx.runThenKill(2, 2);

  expect({
    signal,
    requests: second.requests.length,
    knows: second.requests.join('').includes('Counted at hour 1'),
    starts: second.starts,
  }).toStrictEqual({ signal: 'SIGKILL', requests: 1, knows: false, starts: 1 });
});
