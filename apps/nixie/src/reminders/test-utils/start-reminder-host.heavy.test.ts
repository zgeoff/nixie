import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

function setupTest() {
  const timerSchema = z.object({ key: z.string(), state: z.string(), attempts: z.number() });

  const actSchema = z.object({
    laterDueAtMs: z.number(),
    laterPending: z.boolean(),
    timers: z.array(timerSchema),
  });

  const reminderSchema = z.object({
    text: z.string(),
    state: z.string(),
    attempts: z.number(),
    settledAtMs: z.number().nullable(),
  });

  const jobSchema = z.object({ name: z.string().nullable(), state: z.string(), fires: z.number() });

  const stateSchema = z.object({
    texts: z.array(z.string().nullable()),
    reminders: z.array(reminderSchema),
    timers: z.array(timerSchema),
    jobs: z.array(jobSchema),
  });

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
    // Installs nixie and schedules a repeating job. The process kills itself inside the write that
    // starts the job's first run, before the commit.
    runJobThenDie: async () => {
      const child = spawnChild(['act-job', dataPath]);

      const line = await readLine(child);

      const died = z.object({ diedAtMs: z.number(), timers: z.array(timerSchema) }).parse(line);

      return { exitCode: await child.exited, ...died };
    },
    restartJob: async (diedAtMs: number) => {
      const child = spawnChild(['resume-job', dataPath, String(diedAtMs)]);

      const line = await readLine(child);

      const state = z
        .object({ jobs: z.array(jobSchema), timers: z.array(timerSchema), runs: z.number() })
        .parse(line);

      return { exitCode: await child.exited, ...state };
    },

    // Installs nixie, schedules a job and sets three reminders. Once the first reminder commits, the
    // process kills itself inside the write that fires the second, before the commit, and prints the
    // timers as that write saw them and whether the third reminder was still waiting.
    setThenDie: async () => {
      const child = spawnChild(['act', dataPath]);
      const reader = child.stdout.getReader();

      const decoder = new TextDecoder();

      let printed = '';
      let ended = false;

      // A library warning can come first on stdout, so read until the JSON line or the end.
      while (!ended && !/^\{.*\n/mu.test(printed)) {
        const chunk = await reader.read();

        ended = chunk.done;
        printed += decoder.decode(chunk.value);
      }

      const exitCode = await child.exited;

      const line = printed.split('\n').find((candidate) => candidate.startsWith('{')) ?? '';

      return { exitCode, acted: actSchema.parse(JSON.parse(line)) };
    },

    // Starts nixie again on the same file once the third reminder came due while it was down, and
    // reads the state once a later round delivered a fourth reminder.
    restart: async (laterDueAtMs: number) => {
      const child = spawnChild(['resume', dataPath, String(laterDueAtMs)]);

      const output = await new Response(child.stdout).text();

      const line = output.split('\n').findLast((candidate) => candidate.startsWith('{')) ?? '';
      const parsed: unknown = JSON.parse(line);

      return { exitCode: await child.exited, state: stateSchema.parse(parsed) };
    },
  };
}

test('it delivers a reminder whose delivery died before its commit once, as attempt 1 and saying when it was due, beside one that came due while nixie was down, never delivers again one that committed before, and runs no fired timer again', async () => {
  const ctx = setupTest();

  const died = await ctx.setThenDie();
  const restarted = await ctx.restart(died.acted.laterDueAtMs);

  // Settled after the third came due, so the delivery the death cut off never committed.
  const afterRestart = expect.toSatisfy(
    (settledAtMs: number) => settledAtMs > died.acted.laterDueAtMs,
  );

  const beforeDeath = expect.toSatisfy(
    (settledAtMs: number) => settledAtMs < died.acted.laterDueAtMs,
  );

  const reminderKey = expect.stringMatching(/^reminders\//u);
  const jobKey = expect.stringMatching(/^tasks\//u);

  expect({ died, restarted }).toStrictEqual({
    died: {
      exitCode: 137,
      acted: {
        laterDueAtMs: died.acted.laterDueAtMs,
        laterPending: true,
        timers: expect.toIncludeSameMembers([
          { key: jobKey, state: 'fired', attempts: 1 },
          { key: reminderKey, state: 'fired', attempts: 1 },
          { key: reminderKey, state: 'fired', attempts: 1 },
          { key: reminderKey, state: 'pending', attempts: 0 },
        ]),
      },
    },
    restarted: {
      exitCode: 0,
      state: {
        texts: [
          'Sweep the porch',
          expect.stringMatching(
            /^Water the ferns\n\nIt was set for \w{3} \d+ \w{3}, \d\d:\d\d, UTC, and fired 1 min late\.$/u,
          ),
          'Call the plumber',
          'Feed the cat',
        ],
        reminders: [
          { text: 'Sweep the porch', state: 'delivered', attempts: 1, settledAtMs: beforeDeath },
          { text: 'Water the ferns', state: 'delivered', attempts: 1, settledAtMs: afterRestart },
          { text: 'Call the plumber', state: 'delivered', attempts: 1, settledAtMs: afterRestart },
          { text: 'Feed the cat', state: 'delivered', attempts: 1, settledAtMs: afterRestart },
        ],
        timers: expect.toIncludeSameMembers([
          { key: jobKey, state: 'fired', attempts: 1 },
          { key: reminderKey, state: 'fired', attempts: 1 },
          { key: reminderKey, state: 'fired', attempts: 1 },
          { key: reminderKey, state: 'fired', attempts: 1 },
          { key: reminderKey, state: 'fired', attempts: 1 },
        ]),
        jobs: [{ name: 'Check the gutters', state: 'spent', fires: 1 }],
      },
    },
  });
});

test('it starts a job whose run died before its commit once, at the same time of its schedule', async () => {
  const ctx = setupTest();

  const died = await ctx.runJobThenDie();
  const restarted = await ctx.restartJob(died.diedAtMs);

  const jobKey = expect.stringMatching(/^tasks\//u);

  expect({ died, restarted }).toStrictEqual({
    died: {
      exitCode: 137,
      diedAtMs: expect.any(Number),
      timers: expect.toIncludeSameMembers([
        { key: jobKey, state: 'fired', attempts: 1 },
        { key: jobKey, state: 'pending', attempts: 0 },
      ]),
    },
    restarted: {
      exitCode: 0,
      jobs: [{ name: 'Check the gutters', state: 'scheduled', fires: 1 }],
      timers: expect.toIncludeSameMembers([
        {
          key: died.timers.find((timer) => timer.state === 'fired')?.key,
          state: 'fired',
          attempts: 1,
        },
        { key: jobKey, state: 'pending', attempts: 0 },
      ]),
      runs: 1,
    },
  });
});
