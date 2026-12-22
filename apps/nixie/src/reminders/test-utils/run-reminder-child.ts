// The heavy test's nixie process. act-job: install nixie, schedule a repeating job, and die inside
// the write that starts its first run, before its commit. resume-job: start again a second later,
// and print the job once its run started.
import { writeSync } from 'node:fs';
import { systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { startReminderHost } from './start-reminder-host.ts';

const checkMs = 20;

// About 3 s, inside the heavy lane's limit, so a job that never runs fails with its state.
const checks = 150;
const [mode = '', dataPath = '', diedAtText = ''] = process.argv.slice(2);
const JOB_EVERY_MS = 5 * 60_000;

// Installs nixie, schedules a repeating job, and dies inside the write that starts its run.
if (mode === 'act-job') {
  // The clock starts just before one of the job's times, so the test waits for none.
  const nowMs = Date.now();
  const slotAtMs = Math.ceil(nowMs / JOB_EVERY_MS) * JOB_EVERY_MS;
  const offsetMs = slotAtMs - 1500 - nowMs;
  const clock: Clock = { ...systemClock, now: () => Date.now() + offsetMs };

  const started = await startReminderHost(dataPath, clock, (timers) => {
    writeSync(1, `${JSON.stringify({ diedAtMs: clock.now(), timers })}\n`);

    process.kill(process.pid, 'SIGKILL');
  });

  await started.scheduleRepeatingJob('Check the gutters');
  await Bun.sleep(checkMs * checks);

  throw new Error('the job never ran, so the fault point never did');
}

// Starts again a second after that death, and prints the job once its run started.
if (mode === 'resume-job') {
  const offsetMs = Number(diedAtText) + 1000 - Date.now();
  const clock: Clock = { ...systemClock, now: () => Date.now() + offsetMs };

  const started = await startReminderHost(dataPath, clock, null);
  let state = await started.readState();

  for (let checked = 0; state.jobs[0]?.fires !== 1; checked += 1) {
    if (checked > checks) {
      throw new Error(`the job never ran again: ${JSON.stringify(state)}`);
    }

    await Bun.sleep(checkMs);

    state = await started.readState();
  }

  const runs = await started.countRuns();

  await started.stop();

  console.log(JSON.stringify({ jobs: state.jobs, timers: state.timers, runs }));
}
