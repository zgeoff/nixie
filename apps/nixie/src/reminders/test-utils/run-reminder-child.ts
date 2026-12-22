// The heavy test's nixie process. act-task: install nixie, create a repeating task, and die
// inside the write that starts its first run, before its commit. resume-task: start again a second later,
// and print the task once its run started.
import { writeSync } from 'node:fs';
import { systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { startReminderHost } from './start-reminder-host.ts';

const checkMs = 20;

// About 3 s, inside the heavy lane's limit, so a task that never runs fails with its state.
const checks = 150;
const [mode = '', dataPath = '', diedAtText = ''] = process.argv.slice(2);
const REPEAT_EVERY_MS = 5 * 60_000;

// Installs nixie, creates a repeating task, and dies inside the write that starts its run.
if (mode === 'act-task') {
  // The clock starts just before one of the task's times, so the test waits for none.
  const nowMs = Date.now();
  const slotAtMs = Math.ceil(nowMs / REPEAT_EVERY_MS) * REPEAT_EVERY_MS;
  const offsetMs = slotAtMs - 1500 - nowMs;
  const clock: Clock = { ...systemClock, now: () => Date.now() + offsetMs };

  const started = await startReminderHost(dataPath, clock, (timers) => {
    writeSync(1, `${JSON.stringify({ diedAtMs: clock.now(), timers })}\n`);

    process.kill(process.pid, 'SIGKILL');
  });

  await started.createRepeatingTask('Check the gutters');
  await Bun.sleep(checkMs * checks);

  throw new Error('the task never ran, so the fault point never did');
}

// Starts again a second after that death, and prints the task once its run started.
if (mode === 'resume-task') {
  const offsetMs = Number(diedAtText) + 1000 - Date.now();
  const clock: Clock = { ...systemClock, now: () => Date.now() + offsetMs };

  const started = await startReminderHost(dataPath, clock, null);
  let runs = await started.countRuns();

  for (let checked = 0; runs === 0; checked += 1) {
    if (checked > checks) {
      throw new Error('the task never ran again');
    }

    await Bun.sleep(checkMs);

    runs = await started.countRuns();
  }

  const state = await started.readState();

  await started.stop();

  console.log(JSON.stringify({ tasks: state.tasks, timers: state.timers, runs }));
}
