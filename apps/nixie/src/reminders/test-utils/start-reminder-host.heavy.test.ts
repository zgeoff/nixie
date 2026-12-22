import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

function setupTest() {
  const timerSchema = z.object({ key: z.string(), state: z.string(), attempts: z.number() });
  const taskSchema = z.object({ name: z.string().nullable(), state: z.string() });
  const folder = mkdtempSync(join(tmpdir(), 'nixie-reminders-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-reminder-child.ts');

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const spawnChild = (args: readonly string[]) => {
    const child = Bun.spawn(['bun', childPath, ...args], { stdout: 'pipe', stderr: 'inherit' });

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  const readLine = async (child: ReturnType<typeof spawnChild>): Promise<unknown> => {
    const output = await new Response(child.stdout).text();

    return JSON.parse(output.split('\n').find((line) => line.startsWith('{')) ?? '');
  };

  return {
    // Installs nixie and creates a repeating task. The process kills itself inside the write that
    // starts the task's first run, before the commit.
    runTaskThenDie: async () => {
      const child = spawnChild(['act-task', dataPath]);

      const line = await readLine(child);

      const died = z.object({ diedAtMs: z.number(), timers: z.array(timerSchema) }).parse(line);

      return { exitCode: await child.exited, ...died };
    },
    restartTask: async (diedAtMs: number) => {
      const child = spawnChild(['resume-task', dataPath, String(diedAtMs)]);

      const line = await readLine(child);

      const state = z
        .object({ tasks: z.array(taskSchema), timers: z.array(timerSchema), runs: z.number() })
        .parse(line);

      return { exitCode: await child.exited, ...state };
    },
  };
}

test('it starts a task whose run died before its commit once, at the same time of its schedule', async () => {
  const ctx = setupTest();

  const died = await ctx.runTaskThenDie();
  const restarted = await ctx.restartTask(died.diedAtMs);

  const timerKey = expect.stringMatching(/^time\//u);

  expect({ died, restarted }).toStrictEqual({
    died: {
      exitCode: 137,
      diedAtMs: expect.any(Number),
      timers: expect.toIncludeSameMembers([
        { key: timerKey, state: 'fired', attempts: 1 },
        { key: timerKey, state: 'pending', attempts: 0 },
      ]),
    },
    restarted: {
      exitCode: 0,
      tasks: [{ name: 'Check the gutters', state: 'running' }],
      timers: expect.toIncludeSameMembers([
        {
          key: died.timers.find((timer) => timer.state === 'fired')?.key,
          state: 'fired',
          attempts: 1,
        },
        { key: timerKey, state: 'pending', attempts: 0 },
      ]),
      runs: 1,
    },
  });
});
